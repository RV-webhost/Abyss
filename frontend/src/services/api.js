// src/services/api.js
const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
const ROOT_URL = import.meta.env.VITE_API_URL?.trim() || (local ? 'http://localhost:3000' : window.location.origin);
const BASE_URL = `${ROOT_URL.replace(/\/$/, "")}/api/v1`;

function checkSession(response, token, endpoint) {
  if (response.status === 401 && !endpoint.startsWith('/auth/') && token &&
      token === localStorage.getItem('abyss_token')) {
    window.dispatchEvent(new Event('abyss:expired'));
  }
  return response;
}

const api = {
  async request(endpoint, options = {}) {
    const token = localStorage.getItem("abyss_token");
    const headers = {
      "Content-Type": "application/json",
      ...options.headers,
    };

    if (token && !endpoint.startsWith("/auth/")) headers["Authorization"] = `Bearer ${token}`;

    const config = { ...options, headers };

    const response = await fetch(`${BASE_URL}${endpoint}`, config);
    return checkSession(response, token, endpoint).json();
  },

  get(endpoint, options) {
    return this.request(endpoint, { method: "GET", ...options });
  },

  post(endpoint, body, options) {
    return this.request(endpoint, { method: "POST", body: JSON.stringify(body), ...options });
  },

  delete(endpoint, options) {
    return this.request(endpoint, { method: "DELETE", ...options });
  },

  // 🚨 THE NEW UPGRADE: A dedicated method for reading Server-Sent Events (Streams)
  stream(endpoint, body, options = {}) {
    const token = localStorage.getItem("abyss_token");
    const headers = {
      "Content-Type": "application/json",
      ...options.headers,
    };

    if (token) headers["Authorization"] = `Bearer ${token}`;

    // Notice we DO NOT await response.json() here. We return the raw fetch Promise.
    return fetch(`${BASE_URL}${endpoint}`, { 
      ...options,
      method: "POST",
      headers,
      body: JSON.stringify(body), 
    }).then(response => checkSession(response, token, endpoint));
  }
};

export default api;
