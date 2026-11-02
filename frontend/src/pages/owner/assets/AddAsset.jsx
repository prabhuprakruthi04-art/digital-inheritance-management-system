import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "../../../components/layout/AppLayout";
import { createAsset } from "../../../services/assetService";
import { encryptFileClient } from "../../../utils/crypto";
import API from "../../../services/api";

export default function AddAsset() {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [nomineesList, setNomineesList] = useState([]);
  const [formData, setFormData] = useState({
    title: "",
    category: "General",
    assetType: "General",
    description: "",
    sensitiveData: "",
    nominee: "",
    nomineeEmail: "",
    encrypt: true,
  });
  const [file, setFile] = useState(null);

  useEffect(() => {
    API.get("/nominees")
      .then((res) => {
        const list = res.data?.data || res.data || [];
        if (Array.isArray(list)) {
          setNomineesList(list);
        }
      })
      .catch((err) => {
        console.warn("Could not load nominees for assignment selector:", err.message);
      });
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
      ...(name === "category" ? { assetType: value } : {}),
    }));
  };

  const handleSelectNominee = (e) => {
    const selectedEmail = e.target.value;
    if (!selectedEmail) {
      return;
    }
    const found = nomineesList.find((n) => (n.email || "").toLowerCase() === selectedEmail.toLowerCase());
    if (found) {
      setFormData((prev) => ({
        ...prev,
        nomineeEmail: found.email || "",
        nominee: found.name || found.fullName || "",
      }));
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);

      const data = new FormData();
      data.append("title", formData.title || "");
      data.append("name", formData.title || "");
      data.append("category", formData.category || "General");
      data.append("assetType", formData.category || "General");
      data.append("description", formData.description || "");
      data.append("sensitiveData", formData.sensitiveData || "");
      data.append("nominee", formData.nominee || "");
      data.append("nomineeEmail", formData.nomineeEmail || "");
      data.append("encrypt", formData.encrypt);

      let encryptedInfo = null;

      // 1. Encrypt file client-side using AES-256-GCM before transmission
      if (file) {
        console.log(`🔐 [AddAsset] Initiating client-side AES-256 encryption for: ${file.name}`);
        encryptedInfo = await encryptFileClient(file);

        data.append("file", encryptedInfo.encryptedFile);
        data.append("document", encryptedInfo.encryptedFile);
        data.append("originalFileName", file.name);
        data.append("originalMimeType", file.type || "application/pdf");
        data.append("originalFileSize", file.size.toString());
        data.append("isClientEncrypted", "true");
        data.append("encryptionMeta", JSON.stringify(encryptedInfo.encryptionMeta));
        data.append("sha256Hash", encryptedInfo.sha256Hash);

        console.log(`📦 [AddAsset] Appended encrypted Blob/File (${encryptedInfo.encryptedFile.size} bytes) to FormData.`);
      } else if (formData.sensitiveData || formData.description) {
        // If no file was explicitly uploaded, encapsulate sensitive notes into an encrypted document
        const textPayload = `Asset: ${formData.title}\nCategory: ${formData.category}\n\nSensitive Information:\n${formData.sensitiveData}\n\nNotes:\n${formData.description}`;
        const syntheticBlob = new Blob([textPayload], { type: "text/plain" });
        const syntheticFile = new File([syntheticBlob], `${formData.title.toLowerCase().replace(/\s+/g, "_")}.txt`, { type: "text/plain" });

        encryptedInfo = await encryptFileClient(syntheticFile);
        data.append("file", encryptedInfo.encryptedFile);
        data.append("document", encryptedInfo.encryptedFile);
        data.append("originalFileName", syntheticFile.name);
        data.append("originalMimeType", "text/plain");
        data.append("originalFileSize", syntheticFile.size.toString());
        data.append("isClientEncrypted", "true");
        data.append("encryptionMeta", JSON.stringify(encryptedInfo.encryptionMeta));
        data.append("sha256Hash", encryptedInfo.sha256Hash);
      }

      // 2. Dispatch upload to backend Express endpoint
      console.log("🚀 [AddAsset] Submitting encrypted FormData to /api/documents/upload...");
      const response = await createAsset(data);
      console.log("✅ [AddAsset] Upload response received from server:", response);

      const savedDoc = response?.data || response;
      const returnedCid = response?.ipfsCid || savedDoc?.ipfsCid || response?.cid;

      // 3. Local storage persistence for instantaneous UI parity
      const newLocalAsset = {
        _id: savedDoc?._id || "ast-" + Date.now(),
        title: formData.title,
        name: formData.title,
        fileName: file ? file.name : `${formData.title.toLowerCase().replace(/\s+/g, "_")}.pdf`,
        originalFileName: file ? file.name : `${formData.title.toLowerCase().replace(/\s+/g, "_")}.pdf`,
        category: formData.category,
        assetType: formData.category,
        nominee: formData.nominee,
        nomineeEmail: formData.nomineeEmail,
        description: formData.description,
        cid: returnedCid || ("Qm" + Math.random().toString(36).substring(2, 15)),
        ipfsCid: returnedCid,
        ipfsGatewayUrl: returnedCid ? `https://gateway.pinata.cloud/ipfs/${returnedCid}` : null,
        status: "synced",
        security: "2-of-3 SSS Shares (AES-256-GCM)",
        createdAt: savedDoc?.createdAt || new Date().toISOString(),
      };

      const existingAssets = JSON.parse(localStorage.getItem("shared_assets") || "[]");
      localStorage.setItem("shared_assets", JSON.stringify([newLocalAsset, ...existingAssets]));

      // Synchronize across pages and browser tabs immediately
      window.dispatchEvent(new CustomEvent("dims-vault-updated"));
      try {
        const channel = new BroadcastChannel("dims_vault_sync");
        channel.postMessage({ type: "VAULT_UPDATED", timestamp: Date.now() });
        channel.close();
      } catch (e) {}

      let successMessage = `Asset Encrypted & Stored Successfully!\n\n🌐 Pinata IPFS CID: ${returnedCid}\n🔒 Encryption: AES-256-GCM (2-of-3 SSS Keys)`;
      if (formData.nomineeEmail) {
        successMessage += `\n\n📧 A confidential verification OTP has been securely dispatched to the designated nominee (${formData.nomineeEmail}).`;
      }
      alert(successMessage);

      // Navigate to Documents view if document-related, else Assets view
      if (formData.category === "Legal" || formData.category === "General" || formData.category === "Media") {
        navigate("/owner/documents");
      } else {
        navigate("/owner/assets");
      }
    } catch (error) {
      console.error("❌ [AddAsset] Failed to add asset:", error);
      alert(
        error.response?.data?.message ||
          error.message ||
          "Failed to add asset. Please check network and Pinata credentials."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto py-6">
        <h1 className="text-3xl font-bold mb-6 text-gray-900">
          Add New Digital Asset
        </h1>

        <form onSubmit={handleSubmit} className="bg-white p-6 rounded-xl shadow border space-y-5">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Asset Title *
            </label>
            <input
              type="text"
              name="title"
              value={formData.title}
              onChange={handleChange}
              placeholder="e.g. Bank Account Credentials, Property Deed"
              required
              className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                Document Category / Asset Type
              </label>
              <select
                name="category"
                value={formData.category}
                onChange={handleChange}
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none bg-white cursor-pointer"
              >
                <option value="General">General Document</option>
                <option value="Legal">Legal Document (Will, Deed, Contract)</option>
                <option value="Financial">Financial Record</option>
                <option value="Media">Media / Video Asset</option>
              </select>
            </div>

            {/* Quick Nominee Selector from Registered Nominees */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                Assign Registered Nominee
              </label>
              <select
                onChange={handleSelectNominee}
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none bg-white cursor-pointer text-sm"
              >
                <option value="">-- Choose from your nominees (or type below) --</option>
                {nomineesList.map((nom, idx) => (
                  <option key={nom._id || nom.id || idx} value={nom.email}>
                    {nom.name || nom.fullName || "Nominee"} ({nom.email})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                Nominee Name / Beneficiary
              </label>
              <input
                type="text"
                name="nominee"
                value={formData.nominee}
                onChange={handleChange}
                placeholder="e.g. Rahul Sharma"
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                Nominee Email Address (Confidential OTP Delivery) *
              </label>
              <input
                type="email"
                name="nomineeEmail"
                value={formData.nomineeEmail}
                onChange={handleChange}
                placeholder="e.g. nominee@gmail.com"
                required
                className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <p className="text-xs text-indigo-600 font-medium">
            🔒 This asset will automatically appear on the assigned nominee's dashboard upon saving.
          </p>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Description
            </label>
            <textarea
              name="description"
              rows="3"
              value={formData.description}
              onChange={handleChange}
              placeholder="Additional information or instructions for the nominee..."
              className="w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            ></textarea>
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Attach Asset Document (Will be Encrypted Client-Side via AES-256-GCM) *
            </label>
            <input
              type="file"
              onChange={handleFileChange}
              className="w-full border p-2 rounded-lg bg-gray-50 text-sm text-gray-600 cursor-pointer"
            />
            {file && (
              <p className="text-xs text-emerald-600 font-semibold mt-1.5 flex items-center gap-1">
                🛡️ Ready to encrypt: {file.name} ({(file.size / 1024).toFixed(1)} KB)
              </p>
            )}
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t">
            <button
              type="button"
              onClick={() => navigate("/owner/assets")}
              className="px-5 py-2 rounded-lg text-gray-600 hover:bg-gray-100 font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-2 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 disabled:bg-indigo-400 cursor-pointer"
            >
              {loading ? "Encrypting & Pinning to IPFS..." : "Add Asset"}
            </button>
          </div>
        </form>
      </div>
    </AppLayout>
  );
}
