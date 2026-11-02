import API from "./api";

// --- Owner-side nominee management ---
export const getNominees = async () => {
  const response = await API.get("/nominees");
  return response.data;
};

export const getNomineeById = async (id) => {
  const response = await API.get(`/nominees/${id}`);
  return response.data;
};

export const createNominee = async (data) => {
  const response = await API.post("/nominees", data);
  return response.data;
};

export const updateNominee = async (id, data) => {
  const response = await API.put(`/nominees/${id}`, data);
  return response.data;
};

export const deleteNominee = async (id) => {
  const response = await API.delete(`/nominees/${id}`);
  return response.data;
};

// --- Nominee-side Operations (MongoDB Atlas backed & JWT authenticated) ---

/**
 * Fetch authenticated nominee's registered profile from MongoDB Atlas
 */
export const getMyNomineeProfile = async () => {
  const response = await API.get("/nominee/profile");
  return response.data;
};

/**
 * Fetch assigned digital assets strictly for the logged-in nominee
 */
export const getMyNomineeAssets = async () => {
  const response = await API.get("/nominee/assets");
  return response.data;
};

/**
 * Fetch live inheritance status (Active, Inactive, Available) and Dead Man's Switch countdown
 */
export const getMyInheritanceStatus = async () => {
  const response = await API.get("/nominee/inheritance-status");
  return response.data;
};

/**
 * Retrieve & Decrypt an assigned asset
 * Performs backend authorization check, inheritance condition check,
 * IPFS Pinata retrieval, Shamir key reconstruction, and AES-256 decryption.
 */
export const retrieveAndDecryptAsset = async (assetId, download = false) => {
  const response = await API.get(`/nominee/assets/${assetId}/retrieve`, {
    params: { download },
    responseType: "blob",
  });
  return response;
};

/**
 * Update nominee's registered account settings in MongoDB Atlas
 */
export const updateMyProfile = async (profileData) => {
  const response = await API.put("/auth/profile", profileData);
  return response.data;
};

/**
 * Fetch nominee notifications
 */
export const getNomineeNotifications = async () => {
  const response = await API.get("/notifications");
  return response.data;
};

export default {
  getNominees,
  getNomineeById,
  createNominee,
  updateNominee,
  deleteNominee,
  getMyNomineeProfile,
  getMyNomineeAssets,
  getMyInheritanceStatus,
  retrieveAndDecryptAsset,
  updateMyProfile,
  getNomineeNotifications,
};
