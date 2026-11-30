import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { getToken, removeToken, saveToken } from "../lib/api";

const AuthContext = createContext(null);
const USER_KEY = "inkflow_user";
const TOKEN_KEY = "inkflow_token";

const readSavedUser = () => {
  try {
    const savedUser = localStorage.getItem(USER_KEY);
    return savedUser ? JSON.parse(savedUser) : null;
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => (getToken() ? readSavedUser() : null));

  useEffect(() => {
    const syncSession = (event) => {
      if (event.key === USER_KEY) {
        setUser(event.newValue && getToken() ? readSavedUser() : null);
      } else if (event.key === TOKEN_KEY && !event.newValue) {
        setUser(null);
      }
    };
    window.addEventListener("storage", syncSession);
    return () => window.removeEventListener("storage", syncSession);
  }, []);

  const startSession = ({ token, user: accountUser }) => {
    saveToken(token);
    localStorage.setItem(USER_KEY, JSON.stringify(accountUser));
    setUser(accountUser);
  };

  const endSession = () => {
    removeToken();
    localStorage.removeItem(USER_KEY);
    setUser(null);
  };

  const updateUser = useCallback((updates) => {
    setUser((currentUser) => {
      if (!currentUser) return currentUser;
      const updatedUser = { ...currentUser, ...updates };
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
      } catch (error) {
        console.error("Could not update saved account details:", error);
      }
      return updatedUser;
    });
  }, []);

  return (
    <AuthContext.Provider value={{ user, startSession, endSession, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
};
