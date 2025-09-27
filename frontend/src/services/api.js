// src/services/api.js
const API_BASE = process.env.REACT_APP_API_BASE || "http://localhost:5000/api/v1";

async function parseJSON(response) {
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${response.status} - ${text || response.statusText}`);
  }
  return response.json();
}

export const apiService = {
  getDevices: async () => {
    const res = await fetch(`${API_BASE}/devices`);
    return parseJSON(res);
  },

  getLocations: async () => {
    const res = await fetch(`${API_BASE}/locations`);
    return parseJSON(res);
  },

  addLocation: async (payload) => {
    const res = await fetch(`${API_BASE}/locations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return parseJSON(res);
  },

  getHealthRecords: async () => {
    const res = await fetch(`${API_BASE}/health_records`);
    return parseJSON(res);
  },

  addHealthRecord: async (payload) => {
    const res = await fetch(`${API_BASE}/health_records`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return parseJSON(res);
  },

  getPredictions: async (deviceId, steps=6) => {
    const res = await fetch(`${API_BASE}/predict/${deviceId}?steps=${steps}`);
    return parseJSON(res);
  },

  getAnalysis: async () => {
    const res = await fetch(`${API_BASE}/analysis`);
    return parseJSON(res);
  },

  getHealth: async () => {
    const res = await fetch(`${API_BASE}/system/health`);
    return parseJSON(res);
  },

  exportLocationsCSV: async () => {
    const res = await fetch(`${API_BASE}/export/locations.csv`);
    if (!res.ok) throw new Error("Failed to export CSV");
    const blob = await res.blob();
    return blob;
  }
};
