import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import AppLayout from "../components/layout/AppLayout";

import FileUploader from "../components/ipfs/FileUploader";
import UploadProgress from "../components/ipfs/UploadProgress";
import DocumentList from "../components/ipfs/DocumentList";

import {
  uploadDocument,
  getDocuments,
  deleteDocument,
} from "../services/ipfsApi";
import { encryptFileClient } from "../utils/crypto";

export default function Documents() {
  const { assetId } = useParams();

  const [file, setFile] = useState(null);
  const [documents, setDocuments] = useState([]);

  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const [progress, setProgress] = useState(0);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadDocuments = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await getDocuments(assetId || null);
      const list =
        response?.data?.data ||
        response?.data ||
        response?.documents ||
        (Array.isArray(response) ? response : []);

      const normalizedList = (Array.isArray(list) ? list : []).map((doc) => ({
        ...doc,
        url:
          doc.url ||
          doc.ipfsGatewayUrl ||
          (doc.ipfsCid ? `https://gateway.pinata.cloud/ipfs/${doc.ipfsCid}` : "#"),
      }));

      setDocuments(normalizedList);
    } catch (err) {
      console.warn("Could not load from API, checking local assets:", err);
      try {
        const local = JSON.parse(localStorage.getItem("shared_assets") || "[]");
        if (Array.isArray(local) && local.length > 0) {
          setDocuments(local);
        } else {
          setError(err.response?.data?.message || "Unable to load documents.");
        }
      } catch {
        setError(err.response?.data?.message || "Unable to load documents.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocuments();

    const handleSync = () => loadDocuments();
    window.addEventListener("dims-vault-updated", handleSync);
    return () => window.removeEventListener("dims-vault-updated", handleSync);
  }, [assetId]);

  const handleUpload = async () => {
    if (!file) {
      setError("Please select a document first.");
      return;
    }

    try {
      setUploading(true);
      setProgress(0);
      setMessage("");
      setError("");

      // 1. Client-Side AES-256-GCM Encryption
      console.log(`🔐 [Documents] Encrypting ${file.name} client-side via AES-256-GCM before upload...`);
      const encryptedInfo = await encryptFileClient(file);

      // 2. Build FormData with the encrypted File/Blob
      const formData = new FormData();
      formData.append("file", encryptedInfo.encryptedFile);
      formData.append("document", encryptedInfo.encryptedFile);
      formData.append("originalFileName", file.name);
      formData.append("originalMimeType", file.type || "application/pdf");
      formData.append("originalFileSize", file.size.toString());
      formData.append("isClientEncrypted", "true");
      formData.append("encryptionMeta", JSON.stringify(encryptedInfo.encryptionMeta));
      formData.append("sha256Hash", encryptedInfo.sha256Hash);

      if (assetId) {
        formData.append("assetId", assetId);
      }

      console.log("🚀 [Documents] Sending encrypted FormData to /api/documents/upload...");
      const response = await uploadDocument(formData, (event) => {
        if (event.total) {
          const percentage = Math.round((event.loaded * 100) / event.total);
          setProgress(percentage);
        }
      });

      const returnedCid = response?.ipfsCid || response?.data?.ipfsCid || response?.cid;
      console.log("✅ [Documents] Uploaded successfully! IPFS CID:", returnedCid);

      setMessage(
        `Document encrypted and pinned to Pinata IPFS successfully! CID: ${returnedCid || "Pinned"}`
      );

      // Update local storage
      const newLocalAsset = {
        _id: response?.data?._id || "doc-" + Date.now(),
        title: file.name,
        name: file.name,
        fileName: file.name,
        originalFileName: file.name,
        category: "General",
        cid: returnedCid,
        ipfsCid: returnedCid,
        ipfsGatewayUrl: returnedCid ? `https://gateway.pinata.cloud/ipfs/${returnedCid}` : null,
        url: returnedCid ? `https://gateway.pinata.cloud/ipfs/${returnedCid}` : null,
        status: "synced",
        security: "2-of-3 SSS Shares (AES-256-GCM)",
        createdAt: new Date().toISOString(),
      };
      const existing = JSON.parse(localStorage.getItem("shared_assets") || "[]");
      localStorage.setItem("shared_assets", JSON.stringify([newLocalAsset, ...existing]));
      window.dispatchEvent(new CustomEvent("dims-vault-updated"));

      setFile(null);
      setProgress(0);

      await loadDocuments();
    } catch (err) {
      console.error("❌ [Documents] Upload failed:", err);
      setError(
        err.response?.data?.message ||
          err.message ||
          "Document upload failed. Check network and Pinata credentials."
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (documentId) => {
    const confirmed = window.confirm(
      "Are you sure you want to delete this document?"
    );

    if (!confirmed) {
      return;
    }

    try {
      setError("");
      setMessage("");

      await deleteDocument(documentId);

      setDocuments((currentDocuments) =>
        currentDocuments.filter(
          (document) => (document._id || document.id) !== documentId && document.ipfsCid !== documentId
        )
      );

      const existing = JSON.parse(localStorage.getItem("shared_assets") || "[]");
      const updated = existing.filter(
        (doc) => (doc._id || doc.id) !== documentId && doc.ipfsCid !== documentId && doc.cid !== documentId
      );
      localStorage.setItem("shared_assets", JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent("dims-vault-updated"));

      setMessage("Document deleted successfully.");
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to delete document."
      );
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-6xl">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900">
            Digital Documents
          </h1>

          <p className="mt-2 text-gray-500">
            Encrypted with AES-256-GCM and stored on decentralized IPFS via Pinata.
          </p>
        </div>

        {!assetId && (
          <div className="mb-6 rounded-lg border border-indigo-200 bg-indigo-50 p-4 text-indigo-800 text-sm">
            🔒 All documents uploaded here undergo authenticated AES-256-GCM encryption before leaving your browser and are pinned to IPFS through Pinata.
          </div>
        )}

        <div className="mb-8 rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="mb-5 text-xl font-semibold text-gray-900">
            Upload Document (Client Encrypted via AES-256)
          </h2>

          <FileUploader onUpload={setFile} />

          {file && (
            <div className="mt-5 rounded-lg bg-gray-50 p-4">
              <p className="font-medium text-gray-900">
                Selected file
              </p>

              <p className="mt-1 text-sm text-gray-600">
                {file.name}
              </p>

              <p className="mt-1 text-xs text-gray-500">
                {(file.size / 1024 / 1024).toFixed(2)} MB
              </p>

              <button
                type="button"
                onClick={handleUpload}
                disabled={uploading}
                className="mt-4 rounded-lg bg-indigo-600 px-6 py-2 text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {uploading
                  ? "Encrypting & Uploading to IPFS..."
                  : "Encrypt & Upload Document"}
              </button>

              {uploading && (
                <div className="mt-4">
                  <UploadProgress
                    progress={progress}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {message && (
          <div className="mb-6 rounded-lg bg-green-100 p-4 text-green-700">
            {message}
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-lg bg-red-100 p-4 text-red-700">
            {error}
          </div>
        )}

        <div className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="mb-5 text-xl font-semibold text-gray-900">
            Your Documents
          </h2>

          <DocumentList
            documents={documents}
            loading={loading}
            onDelete={handleDelete}
          />
        </div>
      </div>
    </AppLayout>
  );
}
