// src/pages/DashboardPage.jsx
import React, { useEffect, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, Circle } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { apiService } from "../services/api";
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, BarChart, Bar } from "recharts";

// Fix for default markers in react-leaflet
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

// Custom icons for different device types
const createCustomIcon = (color, type) => {
  return L.divIcon({
    className: 'custom-marker',
    html: `<div style="background-color: ${color}; width: 24px; height: 24px; border-radius: 50%; border: 2px solid white; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">
             <span style="color: white; font-size: 12px; font-weight: bold;">${type.charAt(0)}</span>
           </div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
};

// Haversine formula for distance calculation
function haversine(lon1, lat1, lon2, lat2) {
  const R = 6371000;
  const toRad = (v) => v * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2)*Math.sin(dLat/2) + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)*Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

const DashboardPage = () => {
  const [devices, setDevices] = useState([]);
  const [locations, setLocations] = useState([]);
  const [healthRecords, setHealthRecords] = useState([]);
  const [analysis, setAnalysis] = useState(null);
  const [selectedDevice, setSelectedDevice] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("map");
  const [selectedHealthRecord, setSelectedHealthRecord] = useState(null);

  // Forms state
  const [locationForm, setLocationForm] = useState({ device_id: "", latitude: "", longitude: "", timestamp: "" });
  const [healthForm, setHealthForm] = useState({ device_id: "", age: "", sex: "M", symptoms_score: 0, fever: false, cough: false, latitude: "", longitude: "" });

  const mapCenter = [4.9526, 8.3269];

  const deviceTypes = {
    'phone': { color: '#3498db', icon: '📱' },
    'gps': { color: '#2ecc71', icon: '📍' },
    'wearable': { color: '#9b59b6', icon: '⌚' },
    'default': { color: '#e74c3c', icon: '❓' }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [devRes, locRes, hrRes, anRes] = await Promise.all([
        apiService.getDevices(),
        apiService.getLocations(),
        apiService.getHealthRecords(),
        apiService.getAnalysis()
      ]);
      setDevices(devRes.devices || devRes);
      setLocations(locRes.locations || locRes);
      setHealthRecords(hrRes.health_records || hrRes);
      setAnalysis(anRes || null);
      if ((devRes.devices || devRes).length > 0) {
        setSelectedDevice((devRes.devices || devRes)[0].id);
      }
    } catch (err) {
      console.error("Load error", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  // Load predictions when selectedDevice changes
  useEffect(() => {
    if (!selectedDevice) return;
    apiService.getPredictions(selectedDevice).then(res => {
      setPredictions(res.predicted_route || []);
    }).catch(err => {
      console.error("Pred error", err);
      setPredictions([]);
    });
  }, [selectedDevice]);

  const handleAddLocation = async (e) => {
    e.preventDefault();
    try {
      await apiService.addLocation({
        device_id: parseInt(locationForm.device_id),
        latitude: parseFloat(locationForm.latitude),
        longitude: parseFloat(locationForm.longitude),
        timestamp: locationForm.timestamp || new Date().toISOString()
      });
      await loadAll();
      setLocationForm({ device_id: "", latitude: "", longitude: "", timestamp: "" });
    } catch (err) { console.error(err); }
  };

  const handleAddHealth = async (e) => {
    e.preventDefault();
    try {
      await apiService.addHealthRecord({
        device_id: parseInt(healthForm.device_id),
        age: parseInt(healthForm.age),
        sex: healthForm.sex,
        symptoms_score: parseFloat(healthForm.symptoms_score),
        fever: healthForm.fever,
        cough: healthForm.cough,
        latitude: healthForm.latitude || mapCenter[0],
        longitude: healthForm.longitude || mapCenter[1],
        timestamp: new Date().toISOString()
      });
      await loadAll();
      setHealthForm({ device_id: "", age: "", sex: "M", symptoms_score: 0, fever: false, cough: false, latitude: "", longitude: "" });
    } catch (err) { console.error(err); }
  };

  const deviceLocations = locations.filter(l => l.device_id === Number(selectedDevice)).sort((a,b)=>new Date(a.timestamp)-new Date(b.timestamp));
  const routePolyline = deviceLocations.map(p => [p.latitude, p.longitude]);
  const predPolyline = predictions.map(p => [p.predicted_latitude, p.predicted_longitude]);

  // Simple distance series for chart
  let distanceSeries = [];
  if (deviceLocations.length > 0) {
    let cumulative = 0;
    for (let i=0;i<deviceLocations.length;i++){
      if (i===0){
        distanceSeries.push({time: new Date(deviceLocations[i].timestamp).toLocaleString(), cumulative:0});
      } else {
        const prev = deviceLocations[i-1];
        const cur = deviceLocations[i];
        const seg = haversine(prev.longitude, prev.latitude, cur.longitude, cur.latitude);
        cumulative += seg;
        distanceSeries.push({time: new Date(cur.timestamp).toLocaleString(), cumulative: Math.round(cumulative)});
      }
    }
  }

  // Prepare health data for visualization
  const healthDataBySeverity = [
    { name: 'Mild (0-3)', value: healthRecords.filter(hr => hr.symptoms_score >= 0 && hr.symptoms_score <= 3).length },
    { name: 'Moderate (4-6)', value: healthRecords.filter(hr => hr.symptoms_score >= 4 && hr.symptoms_score <= 6).length },
    { name: 'Severe (7-10)', value: healthRecords.filter(hr => hr.symptoms_score >= 7 && hr.symptoms_score <= 10).length }
  ];

  const getDeviceTypeInfo = (type) => {
    return deviceTypes[type.toLowerCase()] || deviceTypes['default'];
  };

  return (
    <div className="dashboard-container">
      <div className="dashboard-header">
        <div className="header-content">
          <h1>Geo-Tracker — Calabar HDSS</h1>
          <p className="subtitle">Monitoring population movement and health indicators</p>
        </div>
        <button className="refresh-btn" onClick={loadAll}>
          <span className="refresh-icon">↻</span> Refresh Data
        </button>
      </div>

      <div className="dashboard-content">
        <div className="main-panel">
          <div className="panel-tabs">
            <button 
              className={activeTab === "map" ? "tab-btn active" : "tab-btn"} 
              onClick={() => setActiveTab("map")}
            >
              Map View
            </button>
            <button 
              className={activeTab === "analytics" ? "tab-btn active" : "tab-btn"} 
              onClick={() => setActiveTab("analytics")}
            >
              Analytics
            </button>
            <button 
              className={activeTab === "devices" ? "tab-btn active" : "tab-btn"} 
              onClick={() => setActiveTab("devices")}
            >
              Devices
            </button>
          </div>

          <div className="panel-content">
            {activeTab === "map" && (
              <>
                <div className="map-container">
                  <MapContainer center={mapCenter} zoom={13} style={{height:"100%", width:"100%"}}>
                    <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                    
                    {/* Device markers */}
                    {devices.map(dev => {
                      const latest = [...locations].reverse().find(l => l.device_id === dev.id);
                      if (!latest) return null;
                      const typeInfo = getDeviceTypeInfo(dev.type);
                      return (
                        <Marker 
                          key={dev.id} 
                          position={[latest.latitude, latest.longitude]}
                          icon={createCustomIcon(typeInfo.color, dev.type)}
                        >
                          <Popup>
                            <div className="device-popup">
                              <h4>{dev.name}</h4>
                              <p><span className="device-type">{typeInfo.icon} {dev.type}</span></p>
                              <p>Last seen: {new Date(latest.timestamp).toLocaleString()}</p>
                              <button 
                                className="view-details-btn"
                                onClick={() => setSelectedDevice(dev.id)}
                              >
                                View Details
                              </button>
                            </div>
                          </Popup>
                        </Marker>
                      );
                    })}

                    {/* Selected device history polyline */}
                    {routePolyline.length > 0 && (
                      <Polyline 
                        positions={routePolyline} 
                        color="blue" 
                        weight={4}
                        opacity={0.7}
                      />
                    )}

                    {/* Predicted route */}
                    {predPolyline.length > 0 && (
                      <Polyline 
                        positions={predPolyline} 
                        color="orange" 
                        dashArray="6" 
                        weight={3}
                        opacity={0.7}
                      />
                    )}

                    {/* Health record circles */}
                    {healthRecords.map(hr => (
                      <Circle
                        key={"hr-"+hr.id}
                        center={[hr.latitude, hr.longitude]}
                        radius={Math.max(40, hr.symptoms_score * 40)}
                        pathOptions={{
                          color: hr.symptoms_score >= 7 ? "red" : hr.symptoms_score >= 4 ? "orange" : "green", 
                          opacity:0.35,
                          fillOpacity: 0.2
                        }}
                        eventHandlers={{
                          click: () => setSelectedHealthRecord(hr)
                        }}
                      />
                    ))}
                  </MapContainer>
                </div>
                
                <div className="map-legend">
                  <h4>Map Legend</h4>
                  <div className="legend-items">
                    <div className="legend-item">
                      <div className="color-box" style={{backgroundColor: 'blue'}}></div>
                      <span>Device Movement Path</span>
                    </div>
                    <div className="legend-item">
                      <div className="color-box" style={{backgroundColor: 'orange'}}></div>
                      <span>Predicted Path</span>
                    </div>
                    <div className="legend-item">
                      <div className="color-box" style={{backgroundColor: 'green'}}></div>
                      <span>Low Symptoms (0-3)</span>
                    </div>
                    <div className="legend-item">
                      <div className="color-box" style={{backgroundColor: 'orange'}}></div>
                      <span>Moderate Symptoms (4-6)</span>
                    </div>
                    <div className="legend-item">
                      <div className="color-box" style={{backgroundColor: 'red'}}></div>
                      <span>Severe Symptoms (7-10)</span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === "analytics" && (
              <div className="analytics-panel">
                <div className="analytics-section">
                  <h3>Health Status Overview</h3>
                  <div className="chart-container">
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={healthDataBySeverity}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="value" fill="#8884d8" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                
                <div className="analytics-section">
                  <h3>Movement Analysis</h3>
                  {selectedDevice ? (
                    <div className="chart-container">
                      <h4>Distance Traveled - {devices.find(d => d.id === Number(selectedDevice))?.name}</h4>
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={distanceSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                          <XAxis dataKey="time" tick={{fontSize:10}} />
                          <YAxis label={{ value: 'Meters', angle: -90, position: 'insideLeft' }} />
                          <Tooltip />
                          <Line type="monotone" dataKey="cumulative" stroke="#4A90E2" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 6 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p>Select a device to view movement analysis</p>
                  )}
                </div>
              </div>
            )}

            {activeTab === "devices" && (
              <div className="devices-panel">
                <h3>Registered Devices</h3>
                <div className="devices-grid">
                  {devices.map(device => {
                    const typeInfo = getDeviceTypeInfo(device.type);
                    return (
                      <div 
                        key={device.id} 
                        className={`device-card ${selectedDevice === device.id ? 'selected' : ''}`}
                        onClick={() => setSelectedDevice(device.id)}
                      >
                        <div className="device-icon" style={{backgroundColor: typeInfo.color}}>
                          {typeInfo.icon}
                        </div>
                        <div className="device-info">
                          <h4>{device.name}</h4>
                          <p className="device-type">{device.type}</p>
                          <p className="device-id">ID: {device.id}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="sidebar">
          <div className="sidebar-section">
            <h3>System Overview</h3>
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-value">{devices.length}</div>
                <div className="stat-label">Active Devices</div>
              </div>
              <div className="stat-card">
                <div className="stat-value">{locations.length}</div>
                <div className="stat-label">Locations Recorded</div>
              </div>
              <div className="stat-card">
                <div className="stat-value">{healthRecords.length}</div>
                <div className="stat-label">Health Reports</div>
              </div>
            </div>
            
            <div className="info-box">
              <h4>How This System Works</h4>
              <ol>
                <li>Devices track movement and collect location data</li>
                <li>Health symptoms are reported through the system</li>
                <li>AI predicts future movement patterns</li>
                <li>Hotspots are identified for disease monitoring</li>
              </ol>
            </div>
          </div>

          <div className="sidebar-section">
            <h3>Selected Device</h3>
            {selectedDevice ? (
              <div className="device-details">
                <h4>{devices.find(d => d.id === Number(selectedDevice))?.name}</h4>
                <p>Type: {devices.find(d => d.id === Number(selectedDevice))?.type}</p>
                <p>Locations: {deviceLocations.length} points</p>
                <p>Predicted points: {predictions.length}</p>
                
                <div className="action-buttons">
                  <button className="btn-primary">View Details</button>
                  <button className="btn-secondary">Generate Report</button>
                </div>
              </div>
            ) : (
              <p>Select a device from the map or devices tab</p>
            )}
          </div>

          <div className="sidebar-section">
            <h3>Data Entry</h3>
            <div className="tabs">
              <button className="tab-btn">Add Location</button>
              <button className="tab-btn">Report Health</button>
            </div>
            
            <form onSubmit={handleAddLocation} className="data-form">
              <div className="form-group">
                <label>Select Device:</label>
                <select value={locationForm.device_id} onChange={(e)=>setLocationForm({...locationForm, device_id:e.target.value})} required>
                  <option value="">Select device</option>
                  {devices.map(d=> <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div className="form-row">
                <input type="text" placeholder="Latitude" value={locationForm.latitude} onChange={(e)=>setLocationForm({...locationForm, latitude:e.target.value})} required />
                <input type="text" placeholder="Longitude" value={locationForm.longitude} onChange={(e)=>setLocationForm({...locationForm, longitude:e.target.value})} required />
              </div>
              <div className="form-group">
                <label>Timestamp (optional):</label>
                <input type="datetime-local" value={locationForm.timestamp} onChange={(e)=>setLocationForm({...locationForm, timestamp:e.target.value})} />
              </div>
              <button type="submit" className="submit-btn">Add Location</button>
            </form>
          </div>

          <div className="sidebar-section">
            <h3>Recent Health Reports</h3>
            <div className="health-reports">
              {healthRecords.slice(0, 3).map(hr => (
                <div key={hr.id} className="health-report">
                  <div className="symptom-severity" data-severity={hr.symptoms_score >= 7 ? 'high' : hr.symptoms_score >= 4 ? 'medium' : 'low'}>
                    {hr.symptoms_score}/10
                  </div>
                  <div className="report-details">
                    <p>Device: {devices.find(d => d.id === hr.device_id)?.name || 'Unknown'}</p>
                    <p>{hr.fever && 'Fever • '}{hr.cough && 'Cough'}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
        .dashboard-container {
          display: flex;
          flex-direction: column;
          height: 100vh;
          background-color: #f5f7f9;
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          color: #2c3e50;
          overflow: hidden;
        }
        
        .dashboard-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 16px 24px;
          background: white;
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
          z-index: 10;
        }
        
        .header-content h1 {
          margin: 0;
          font-size: 1.5rem;
          font-weight: 600;
          color: #2c3e50;
        }
        
        .subtitle {
          margin: 4px 0 0 0;
          font-size: 0.875rem;
          color: #7f8c8d;
        }
        
        .refresh-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 16px;
          background-color: #3498db;
          color: white;
          border: none;
          border-radius: 4px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.2s;
        }
        
        .refresh-btn:hover {
          background-color: #2980b9;
        }
        
        .refresh-icon {
          font-size: 1.1rem;
        }
        
        .dashboard-content {
          display: flex;
          flex: 1;
          gap: 24px;
          padding: 24px;
          overflow: hidden;
        }
        
        .main-panel {
          flex: 1;
          display: flex;
          flex-direction: column;
          min-width: 0;
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.05);
          overflow: hidden;
        }
        
        .panel-tabs {
          display: flex;
          border-bottom: 1px solid #eaecef;
          background: #f8f9fa;
        }
        
        .tab-btn {
          padding: 12px 20px;
          background: none;
          border: none;
          cursor: pointer;
          font-weight: 500;
          color: #6c757d;
          transition: all 0.2s;
        }
        
        .tab-btn.active {
          color: #3498db;
          border-bottom: 2px solid #3498db;
          background: white;
        }
        
        .tab-btn:hover {
          color: #3498db;
          background: rgba(52, 152, 219, 0.1);
        }
        
        .panel-content {
          flex: 1;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        
        .map-container {
          flex: 1;
          min-height: 400px;
        }
        
        .map-legend {
          padding: 16px;
          border-top: 1px solid #eaecef;
          background: #f8f9fa;
        }
        
        .map-legend h4 {
          margin: 0 0 12px 0;
          font-size: 1rem;
        }
        
        .legend-items {
          display: flex;
          flex-wrap: wrap;
          gap: 16px;
        }
        
        .legend-item {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 0.875rem;
        }
        
        .color-box {
          width: 16px;
          height: 16px;
          border-radius: 3px;
        }
        
        .analytics-panel {
          padding: 20px;
          overflow-y: auto;
        }
        
        .analytics-section {
          margin-bottom: 32px;
        }
        
        .analytics-section h3 {
          margin: 0 0 16px 0;
          color: #2c3e50;
        }
        
        .devices-panel {
          padding: 20px;
          overflow-y: auto;
        }
        
        .devices-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
          gap: 16px;
        }
        
        .device-card {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 16px;
          border: 1px solid #eaecef;
          border-radius: 8px;
          cursor: pointer;
          transition: all 0.2s;
        }
        
        .device-card:hover {
          border-color: #3498db;
          box-shadow: 0 4px 8px rgba(0,0,0,0.1);
        }
        
        .device-card.selected {
          border-color: #3498db;
          background-color: rgba(52, 152, 219, 0.1);
        }
        
        .device-icon {
          width: 40px;
          height: 40px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.2rem;
          color: white;
        }
        
        .device-info h4 {
          margin: 0;
          font-size: 1rem;
        }
        
        .device-type {
          margin: 4px 0;
          font-size: 0.875rem;
          color: #6c757d;
        }
        
        .device-id {
          margin: 0;
          font-size: 0.75rem;
          color: #adb5bd;
        }
        
        .device-popup h4 {
          margin: 0 0 8px 0;
        }
        
        .device-type {
          display: inline-block;
          padding: 2px 8px;
          background: #f8f9fa;
          border-radius: 4px;
          font-size: 0.875rem;
        }
        
        .view-details-btn {
          margin-top: 8px;
          padding: 4px 8px;
          background: #3498db;
          color: white;
          border: none;
          border-radius: 4px;
          font-size: 0.875rem;
          cursor: pointer;
        }
        
        .sidebar {
          width: 360px;
          display: flex;
          flex-direction: column;
          gap: 20px;
          overflow-y: auto;
        }
        
        .sidebar-section {
          padding: 20px;
          border-radius: 8px;
          background: white;
          box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
          border: 1px solid #eaecef;
        }
        
        .sidebar-section h3 {
          margin-top: 0;
          margin-bottom: 16px;
          font-size: 1.125rem;
          color: #2c3e50;
          font-weight: 600;
        }
        
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          margin-bottom: 16px;
        }
        
        .stat-card {
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 12px;
          background: #f8f9fa;
          border-radius: 8px;
        }
        
        .stat-value {
          font-size: 1.5rem;
          font-weight: 600;
          color: #2c3e50;
        }
        
        .stat-label {
          font-size: 0.75rem;
          color: #6c757d;
          text-align: center;
        }
        
        .info-box {
          padding: 16px;
          background: #e3f2fd;
          border-radius: 8px;
          font-size: 0.875rem;
        }
        
        .info-box h4 {
          margin: 0 0 12px 0;
          color: #1565c0;
        }
        
        .info-box ol {
          margin: 0;
          padding-left: 20px;
        }
        
        .info-box li {
          margin-bottom: 8px;
        }
        
        .device-details {
          padding: 12px;
          background: #f8f9fa;
          border-radius: 8px;
        }
        
        .device-details h4 {
          margin: 0 0 8px 0;
        }
        
        .action-buttons {
          display: flex;
          gap: 8px;
          margin-top: 12px;
        }
        
        .btn-primary, .btn-secondary {
          padding: 8px 12px;
          border: none;
          border-radius: 4px;
          font-size: 0.875rem;
          cursor: pointer;
        }
        
        .btn-primary {
          background: #3498db;
          color: white;
        }
        
        .btn-secondary {
          background: #e9ecef;
          color: #6c757d;
        }
        
        .data-form {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        
        .form-group {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        
        .form-group label {
          font-size: 0.875rem;
          font-weight: 500;
          color: #495057;
        }
        
        .form-group select, 
        .form-group input {
          padding: 8px 12px;
          border: 1px solid #ced4da;
          border-radius: 4px;
          font-size: 0.875rem;
        }
        
        .form-row {
          display: flex;
          gap: 8px;
        }
        
        .form-row select, 
        .form-row input {
          flex: 1;
        }
        
        .submit-btn {
          padding: 10px 16px;
          background-color: #28a745;
          color: white;
          border: none;
          border-radius: 4px;
          font-weight: 500;
          cursor: pointer;
        }
        
        .health-reports {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        
        .health-report {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px;
          background: #f8f9fa;
          border-radius: 6px;
        }
        
        .symptom-severity {
          width: 50px;
          height: 50px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 50%;
          font-weight: 600;
          color: white;
        }
        
        .symptom-severity[data-severity="high"] {
          background: #dc3545;
        }
        
        .symptom-severity[data-severity="medium"] {
          background: #fd7e14;
        }
        
        .symptom-severity[data-severity="low"] {
          background: #28a745;
        }
        
        .report-details {
          flex: 1;
        }
        
        .report-details p {
          margin: 0;
          font-size: 0.875rem;
        }
        
        .chart-container {
          margin-top: 16px;
          background: white;
          padding: 16px;
          border-radius: 8px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        }
        
        @media (max-width: 1024px) {
          .dashboard-content {
            flex-direction: column;
          }
          
          .sidebar {
            width: 100%;
          }
        }
      `}</style>
    </div>
  );
};

export default DashboardPage;