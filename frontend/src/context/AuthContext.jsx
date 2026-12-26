import { useState, useEffect } from "react";

import { AuthContext } from './useAuth';

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(localStorage.getItem("abyss_token") || null);

  const login = (newToken) => {
    localStorage.setItem("abyss_token", newToken);
    setToken(newToken);
  };

  const logout = () => {
    localStorage.removeItem("abyss_token");
    setToken(null);
  };

  useEffect(() => {
    window.addEventListener('abyss:expired', logout);
    const sync = event => {
      if (event.key === 'abyss_token' || event.key === null)
        setToken(localStorage.getItem('abyss_token'));
    };
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('abyss:expired', logout);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return (
    <AuthContext.Provider value={{ token, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};
