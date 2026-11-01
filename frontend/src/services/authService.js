import API from "./api";

/**
 * Register a new user (OWNER or NOMINEE) in MongoDB Atlas
 * @param {Object} userData - { fullName, email, phone, password, role, ownerId }
 */
export const register = async (userData) => {
  const response = await API.post("/auth/register", userData);
  return response.data;
};

/**
 * Authenticate user with MongoDB Atlas credentials
 * @param {Object} credentials - { email, password, role }
 */
export const login = async (credentials) => {
  const response = await API.post("/auth/login", credentials);
  return response.data;
};

/**
 * Fetch currently authenticated user profile
 */
export const getCurrentUser = async () => {
  const response = await API.get("/auth/me");
  return response.data;
};

/**
 * Log out and clear stored session tokens
 */
export const logout = () => {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  window.location.href = "/login";
};

export default {
  register,
  login,
  getCurrentUser,
  logout,
};
