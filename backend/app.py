# app.py
from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
from datetime import datetime, timedelta
import random, math, io, csv, os, pickle
from collections import defaultdict
import numpy as np
from sklearn.linear_model import LinearRegression

app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": "*"}})

# ---------- Mock Devices (represent population trackers in Calabar) ----------
mock_devices = [
    {"id": 1, "name": "Tracker-001", "type": "person"},
    {"id": 2, "name": "Tracker-002", "type": "person"},
    {"id": 3, "name": "Tracker-003", "type": "vehicle"}
]

# Base Calabar coordinate (approx): 4.9526, 8.3269
BASE_LAT = 4.9526
BASE_LON = 8.3269

def jitter_point(lat, lon, meters):
    """Return a jittered lat/lon ~ meters away"""
    km = meters / 1000.0
    dlat = (km / 111.0) * random.uniform(-1, 1)
    dlon = (km / (111.0 * math.cos(math.radians(lat)))) * random.uniform(-1, 1)
    return lat + dlat, lon + dlon

# ---------- Mock Location Records ----------
mock_locations = []
rec_id = 1
now = datetime.now()

for d in mock_devices:
    n_points = random.randint(12, 20)
    for i in range(n_points):
        ts = now - timedelta(hours=random.uniform(0, 72))  # within last 72 hours
        lat, lon = jitter_point(BASE_LAT, BASE_LON, random.uniform(20, 2000))
        mock_locations.append({
            "id": rec_id,
            "device_id": d["id"],
            "timestamp": ts.isoformat(),
            "latitude": round(lat, 6),
            "longitude": round(lon, 6),
            "status": random.choice(["moving", "stationary"])
        })
        rec_id += 1

# sort by timestamp
mock_locations = sorted(mock_locations, key=lambda r: r['timestamp'])

# ---------- Mock Health Records (linked to device / location) ----------
# health record fields: id, device_id, timestamp, age, sex, symptoms_score (0-10), fever (bool), cough (bool)
mock_health_records = []
hr_id = 1
for loc in random.sample(mock_locations, k=min(40, len(mock_locations))):
    record = {
        "id": hr_id,
        "device_id": loc["device_id"],
        "timestamp": loc["timestamp"],
        "age": random.randint(1, 80),
        "sex": random.choice(["M", "F"]),
        "symptoms_score": random.choice([0, 1, 2, 3, 4, 5, 6]),  # simple severity proxy
        "fever": random.choice([True, False, False]),
        "cough": random.choice([True, False, False]),
        "latitude": loc["latitude"],
        "longitude": loc["longitude"]
    }
    mock_health_records.append(record)
    hr_id += 1

# ---------- Simple helper functions ----------
def numeric_time_from_iso(iso_ts):
    return (datetime.fromisoformat(iso_ts) - datetime(1970,1,1)).total_seconds()

def find_device(device_id):
    return next((d for d in mock_devices if d['id'] == device_id), None)

# ---------- Prediction utilities ----------
def predict_locations_for_device(device_id, steps=5, interval_minutes=5):
    pts = [p for p in mock_locations if p['device_id'] == device_id]
    if len(pts) < 3:
        return []
    dates = [datetime.fromisoformat(p['timestamp']) for p in pts]
    t0 = min(dates)
    X = np.array([(d - t0).total_seconds() for d in dates]).reshape(-1, 1)
    y_lat = np.array([p['latitude'] for p in pts])
    y_lon = np.array([p['longitude'] for p in pts])

    lat_model = LinearRegression().fit(X, y_lat)
    lon_model = LinearRegression().fit(X, y_lon)
    last_time = max(dates)
    preds = []
    for s in range(1, steps + 1):
        pred_time = last_time + timedelta(minutes=s * interval_minutes)
        sec = (pred_time - t0).total_seconds()
        pred_lat = float(lat_model.predict([[sec]])[0]) + random.uniform(-0.00003, 0.00003)
        pred_lon = float(lon_model.predict([[sec]])[0]) + random.uniform(-0.00003, 0.00003)
        preds.append({
            "predicted_time": pred_time.isoformat(),
            "predicted_latitude": round(pred_lat, 6),
            "predicted_longitude": round(pred_lon, 6)
        })
    return preds

# Simple health-risk predictor: uses a saved model if exists; else heuristic
MODEL_PATH = "model/health_risk_model.pkl"
def predict_health_risk(age, symptoms_score, fever, cough):
    # try to use a trained model if present
    if os.path.exists(MODEL_PATH):
        try:
            with open(MODEL_PATH, "rb") as f:
                model_data = pickle.load(f)
                model = model_data.get('model')
                # feature order: age, symptoms_score, fever, cough
                X = np.array([[age, symptoms_score, int(fever), int(cough)]])
                proba = model.predict_proba(X)[0][1]  # prob of '1' (high risk)
                return float(proba)
        except Exception:
            pass
    # fallback heuristic
    score = symptoms_score / 10.0
    if fever: score += 0.15
    if cough: score += 0.1
    # age factor
    if age >= 60:
        score += 0.12
    return min(1.0, round(score, 3))

# ---------- Hotspot detection (very simple grid-based clustering) ----------
def compute_hotspots(locations, grid_size_m=500):
    """Return hotspots as grid cells with count > threshold.
       grid_size_m: size of a grid cell in meters (approx)
    """
    if not locations:
        return []
    # convert to simple integer grid via lat/lon delta approximations
    grid = defaultdict(int)
    # approx conversions
    meter_lat = 1 / 111000.0  # degrees per meter for lat
    meter_lon = 1 / (111000.0 * math.cos(math.radians(BASE_LAT)))
    lat_step = meter_lat * grid_size_m
    lon_step = meter_lon * grid_size_m

    for p in locations:
        gx = int(p['latitude'] // lat_step)
        gy = int(p['longitude'] // lon_step)
        grid[(gx, gy)] += 1

    # hotspots = cells with counts >= threshold (e.g., top 20% by count or >=3)
    cells = sorted(((k, c) for k, c in grid.items()), key=lambda x: x[1], reverse=True)
    threshold = max(3, int(len(locations) * 0.02))  # at least 2% of records or 3
    hotspots = []
    for (gx, gy), count in cells:
        if count >= threshold:
            # center lat/lon approx
            center_lat = (gx + 0.5) * lat_step
            center_lon = (gy + 0.5) * lon_step
            hotspots.append({
                "grid": [gx, gy],
                "count": count,
                "center_lat": round(center_lat, 6),
                "center_lon": round(center_lon, 6)
            })
    return hotspots

# ---------- API Endpoints ----------
@app.route("/api/v1/devices", methods=["GET"])
def get_devices():
    return jsonify({"devices": mock_devices})

@app.route("/api/v1/locations", methods=["GET"])
def get_locations():
    return jsonify({"locations": mock_locations})

@app.route("/api/v1/locations", methods=["POST"])
def add_location():
    global rec_id
    data = request.get_json()
    try:
        device_id = int(data['device_id'])
        latitude = float(data['latitude'])
        longitude = float(data['longitude'])
        timestamp = data.get('timestamp', datetime.now().isoformat())
    except Exception:
        return jsonify({"error": "Invalid payload; device_id, latitude, longitude required"}), 400
    record = {
        "id": rec_id,
        "device_id": device_id,
        "timestamp": timestamp,
        "latitude": round(latitude, 6),
        "longitude": round(longitude, 6),
        "status": data.get("status", "moving")
    }
    mock_locations.append(record)
    rec_id += 1
    return jsonify({"location": record}), 201

@app.route("/api/v1/health_records", methods=["GET"])
def get_health_records():
    return jsonify({"health_records": mock_health_records})

@app.route("/api/v1/health_records", methods=["POST"])
def add_health_record():
    global hr_id
    data = request.get_json()
    try:
        device_id = int(data['device_id'])
        age = int(data['age'])
        sex = data['sex']
        symptoms_score = float(data.get('symptoms_score', 0))
        fever = bool(data.get('fever', False))
        cough = bool(data.get('cough', False))
        timestamp = data.get('timestamp', datetime.now().isoformat())
        lat = float(data.get('latitude', BASE_LAT))
        lon = float(data.get('longitude', BASE_LON))
    except Exception:
        return jsonify({"error": "Invalid health payload"}), 400

    rec = {
        "id": hr_id,
        "device_id": device_id,
        "timestamp": timestamp,
        "age": age,
        "sex": sex,
        "symptoms_score": symptoms_score,
        "fever": fever,
        "cough": cough,
        "latitude": round(lat, 6),
        "longitude": round(lon, 6),
        "risk_score": predict_health_risk(age, symptoms_score, fever, cough)
    }
    mock_health_records.append(rec)
    hr_id += 1
    return jsonify({"health_record": rec}), 201

@app.route("/api/v1/predict/<int:device_id>", methods=["GET"])
def get_prediction(device_id):
    steps = int(request.args.get("steps", 6))
    pred_locs = predict_locations_for_device(device_id, steps=steps)
    # get latest health record for this device and predict risk for next step (very naive)
    device_hr = [h for h in mock_health_records if h['device_id'] == device_id]
    next_health = {}
    if device_hr:
        h = device_hr[-1]
        # degrade or slightly change symptoms randomly
        next_risk = predict_health_risk(h['age'], max(0, h['symptoms_score'] + random.choice([-1, 0, 1])), h['fever'], h['cough'])
        next_health = {"predicted_risk": next_risk}
    return jsonify({"device_id": device_id, "predicted_route": pred_locs, "predicted_health": next_health})

@app.route("/api/v1/analysis", methods=["GET"])
def get_analysis():
    stats = {
        "total_locations": len(mock_locations),
        "total_devices": len(mock_devices),
        "total_health_records": len(mock_health_records),
        "bounding_box": {
            "min_lat": min([l['latitude'] for l in mock_locations]) if mock_locations else None,
            "max_lat": max([l['latitude'] for l in mock_locations]) if mock_locations else None,
            "min_lon": min([l['longitude'] for l in mock_locations]) if mock_locations else None,
            "max_lon": max([l['longitude'] for l in mock_locations]) if mock_locations else None
        },
        "records_per_device": defaultdict(int)
    }
    for l in mock_locations:
        stats['records_per_device'][l['device_id']] += 1
    # convert defaultdict
    stats['records_per_device'] = dict(stats['records_per_device'])
    stats['hotspots'] = compute_hotspots(mock_locations, grid_size_m=500)
    return jsonify(stats)

@app.route("/api/v1/export/locations.csv", methods=["GET"])
def export_locations_csv():
    si = io.StringIO()
    writer = csv.writer(si)
    writer.writerow(["id", "device_id", "timestamp", "latitude", "longitude", "status"])
    for r in mock_locations:
        writer.writerow([r['id'], r['device_id'], r['timestamp'], r['latitude'], r['longitude'], r.get('status','')])
    output = io.BytesIO()
    output.write(si.getvalue().encode())
    output.seek(0)
    return send_file(output, mimetype="text/csv", as_attachment=True, download_name="locations.csv")

@app.route("/api/v1/system/health", methods=["GET"])
def health_check():
    return jsonify({"status": "healthy", "now": datetime.now().isoformat()})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
