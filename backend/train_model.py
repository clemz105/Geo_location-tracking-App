# train_model.py
import pandas as pd
import pickle
import os
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report

MODEL_DIR = "model"
MODEL_PATH = os.path.join(MODEL_DIR, "health_risk_model.pkl")

# Try to gather data from a CSV or from the running app (if you exported)
# For demo: we'll create a small DataFrame using heuristic labels based on symptoms_score
def build_df_from_mock():
    try:
        import requests
        res = requests.get("http://localhost:5000/api/v1/health_records")
        data = res.json().get("health_records", [])
    except Exception:
        print("Could not hit API. Looking for local 'health_records.csv' or exiting.")
        data = []
    if not data:
        return None
    df = pd.DataFrame(data)
    # create binary target: high risk if symptoms_score >= 4 or fever True
    df['high_risk'] = ((df['symptoms_score'] >= 4) | (df['fever'] == True)).astype(int)
    return df

def main():
    df = build_df_from_mock()
    if df is None:
        print("No data available to train.")
        return
    features = ['age', 'symptoms_score', 'fever', 'cough']
    X = df[features].copy()
    X['fever'] = X['fever'].astype(int)
    X['cough'] = X['cough'].astype(int)
    y = df['high_risk']
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
    model = RandomForestClassifier(n_estimators=50, random_state=42)
    model.fit(X_train, y_train)
    preds = model.predict(X_test)
    print(classification_report(y_test, preds))
    os.makedirs(MODEL_DIR, exist_ok=True)
    with open(MODEL_PATH, "wb") as f:
        pickle.dump({'model': model}, f)
    print("Saved model to", MODEL_PATH)

if __name__ == "__main__":
    main()
