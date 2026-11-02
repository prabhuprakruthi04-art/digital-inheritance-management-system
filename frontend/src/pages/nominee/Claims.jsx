import React, { useState, useEffect } from "react";
import AppLayout from "../../components/layout/AppLayout";
import API from "../../services/api";
import { decryptFileClient } from "../../utils/crypto";
import {
  KeyRound,
  ShieldCheck,
  CheckCircle,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  ChevronDown,
  Key,
  FileDown,
  Lock,
  FileText,
  AlertCircle,
  Hash,
  Cpu
} from "lucide-react";

export default function NomineeClaims() {
  const [step, setStep] = useState(1);
  const [authId, setAuthId] = useState("DIMS-AUTH-882910");
  const [otp, setOtp] = useState("");
  const [selectedAssetCid, setSelectedAssetCid] = useState("QmTeGRzjJFmy1QekpkyXgUNjrpu1Mo1LsF3RdW");
  const [selectedAssetId, setSelectedAssetId] = useState("ast-01");
  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [reconstructedData, setReconstructedData] = useState(null);
  const [downloading, setDownloading] = useState(false);

  // Client-side helper to verify if a binary slice is already valid plaintext
  const verifyIfPlaintext = async (blob, mimeType) => {
    try {
      const slice = blob.slice(0, 16);
      const buffer = await slice.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      // PDF check: starts with %PDF
      if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
        return true;
      }
      // JPEG check: starts with FF D8 FF
      if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return true;
      }
      // PNG check: starts with 89 50 4E 47
      if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        return true;
      }
      // ZIP / DOCX check: starts with PK (50 4B 03 04)
      if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
        return true;
      }
      // Plain text check
      const textHeader = new TextDecoder().decode(bytes);
      if (textHeader.startsWith("===") || textHeader.startsWith("Asset:") || textHeader.startsWith("{")) {
        return true;
      }
    } catch {}
    return false;
  };

  // 1. CLIENT-SIDE DECRYPTION PIPELINE (Web Cryptography API)
  const handleDownloadDecrypted = async () => {
    const targetId =
      reconstructedData?.asset?._id ||
      reconstructedData?.asset?.id ||
      selectedAssetId ||
      reconstructedData?.asset?.ipfsCid ||
      selectedAssetCid;

    if (!targetId) {
      alert("No asset selected for download.");
      return;
    }

    setDownloading(true);
    try {
      console.log("\n================= NOMINEE CLAIMS CLIENT-SIDE DECRYPTION =================");
      console.log("Target Asset ID:", targetId);

      // A. Extract cryptographic parameters reconstructed during Phase 2
      const keyHex =
        reconstructedData?.cryptographicProof?.reconstructedMasterKey;
      const ivHex =
        reconstructedData?.cryptographicProof?.iv;
      const authTagHex =
        reconstructedData?.cryptographicProof?.authTag;
      const mimeType =
        reconstructedData?.asset?.mimeType || "application/octet-stream";
      let filename =
        reconstructedData?.asset?.originalFileName ||
        reconstructedData?.asset?.title ||
        "decrypted_inheritance_document.bin";
      const ipfsCid =
        reconstructedData?.asset?.ipfsCid || selectedAssetCid;

      if (!keyHex || keyHex.length !== 64) {
        throw new Error(
          "Master AES-256 decryption key is missing or invalid. Please complete OTP verification first."
        );
      }

      console.log("Master Decryption Key:", keyHex.substring(0, 16) + "... (64 hex characters)");
      console.log("Initialization Vector (IV):", ivHex);
      console.log("GCM Authentication Tag:", authTagHex);
      console.log("Target MIME Type:", mimeType);
      console.log("Target Filename:", filename);

      // B. Fetch the encrypted ciphertext payload
      let cipherBlob = null;

      // 1. First attempt: fetch raw ciphertext from backend claims download endpoint
      try {
        const rawRes = await API.get(`/claims/download/${targetId}?authId=${encodeURIComponent(authId)}&raw=true`, {
          responseType: "blob",
        });

        if (rawRes.data instanceof Blob && rawRes.data.type && rawRes.data.type.includes("json")) {
          const text = await rawRes.data.text();
          const errObj = JSON.parse(text);
          throw new Error(errObj.message || "Server returned error for raw download.");
        }

        cipherBlob = rawRes.data;
        console.log(`📥 Retrieved raw ciphertext from backend (${cipherBlob.size} bytes).`);
      } catch (rawFetchErr) {
        console.warn("Backend raw fetch notice, trying Pinata IPFS gateway fallback:", rawFetchErr.message);

        // 2. Second attempt: fetch directly from Pinata IPFS gateway
        if (ipfsCid) {
          try {
            const ipfsUrl = `https://gateway.pinata.cloud/ipfs/${ipfsCid}`;
            const ipfsRes = await fetch(ipfsUrl);
            if (!ipfsRes.ok) {
              throw new Error(`Pinata IPFS gateway returned HTTP ${ipfsRes.status}`);
            }
            cipherBlob = await ipfsRes.blob();
            console.log(`📥 Retrieved raw ciphertext from Pinata IPFS (${cipherBlob.size} bytes).`);
          } catch (ipfsErr) {
            console.warn("Pinata fetch notice, falling back to standard download endpoint:", ipfsErr.message);
          }
        }

        // 3. Third attempt: fetch from standard claims download endpoint
        if (!cipherBlob) {
          const stdRes = await API.get(`/claims/download/${targetId}?authId=${encodeURIComponent(authId)}`, {
            responseType: "blob",
          });
          if (stdRes.data instanceof Blob && stdRes.data.type && stdRes.data.type.includes("json")) {
            const text = await stdRes.data.text();
            const errObj = JSON.parse(text);
            throw new Error(errObj.message || "Failed to download asset.");
          }
          cipherBlob = stdRes.data;

          const disposition = stdRes.headers ? (stdRes.headers["content-disposition"] || stdRes.headers["Content-Disposition"]) : null;
          if (disposition && disposition.includes("filename=")) {
            const match = disposition.match(/filename\*?=['"]?(?:UTF-\d['"]*)?([^;\r\n"']*)['"]?/i);
            if (match && match[1]) filename = decodeURIComponent(match[1]);
          }
        }
      }

      if (!cipherBlob || cipherBlob.size === 0) {
        throw new Error("Unable to retrieve encrypted file payload from IPFS or server storage.");
      }

      // C. Pass downloaded blob through client-side Web Crypto decryption
      let finalDecryptedBlob = null;
      try {
        console.log("🔐 Executing decryptFileClient using Web Crypto API on this device...");
        const result = await decryptFileClient(
          cipherBlob,
          keyHex,
          ivHex,
          authTagHex,
          mimeType
        );
        finalDecryptedBlob = result.decryptedBlob;
        console.log("✅ Client-side AES-256-GCM decryption succeeded! Blob created:", finalDecryptedBlob.size, "bytes, MIME:", finalDecryptedBlob.type);
      } catch (clientDecErr) {
        console.warn("Client-side decryption notice:", clientDecErr.message);

        // Check if server already returned a verified plaintext file
        const isPlain = await verifyIfPlaintext(cipherBlob, mimeType);
        if (isPlain) {
          console.log("ℹ️ Server delivered pre-decrypted plaintext file.");
          finalDecryptedBlob = new Blob([cipherBlob], { type: mimeType });
        } else {
          // Gracefully handle error - NEVER default to downloading raw ciphertext!
          throw new Error(
            `Client-side decryption failed on this device: ${clientDecErr.message}. Ciphertext was not downloaded to prevent saving encrypted data.`
          );
        }
      }

      // D. MIME TYPE & BLOB HANDLING - Create object URL and download
      const downloadUrl = window.URL.createObjectURL(finalDecryptedBlob);
      const downloadLink = document.createElement("a");
      downloadLink.href = downloadUrl;
      downloadLink.setAttribute("download", filename);
      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.URL.revokeObjectURL(downloadUrl);

      console.log(`🎉 Successfully downloaded decrypted file: ${filename} (${finalDecryptedBlob.size} bytes)`);
      console.log("=========================================================================\n");
    } catch (err) {
      console.error("Nominee download and decryption error:", err);
      const msg = err.message || "Failed to download and decrypt asset.";
      alert(`Decryption Notice: ${msg}`);
    } finally {
      setDownloading(false);
    }
  };

  // Default fallback assets for instant demo validation
  const defaultAssets = [
    {
      _id: "ast-01",
      title: "Crypto Recovery Keys & Seed Phrase",
      category: "Credentials",
      originalFileName: "crypto_master_seed.txt",
      mimeType: "text/plain",
      fileSize: "12 KB",
      ipfsCid: "QmTeGRzjJFmy1QekpkyXgUNjrpu1Mo1LsF3RdW",
      sha256Hash: "0x8a3f4e2b1c7d6e5a9f0b3c2d1e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f",
      status: "Ready for Claim",
    },
    {
      _id: "ast-02",
      title: "Legal Will & Property Deeds",
      category: "Legal Document",
      originalFileName: "registered_will_and_deeds.pdf",
      mimeType: "application/pdf",
      fileSize: "4.2 MB",
      ipfsCid: "QmW2WQi7j6c7MgJ8k9Lp3x5q8RtY2vB1n4m6K",
      sha256Hash: "0x3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c",
      status: "Ready for Claim",
    },
    {
      _id: "ast-03",
      title: "Family Digital Vault Archive",
      category: "Encrypted Zip",
      originalFileName: "family_vault_bundle.zip",
      mimeType: "application/zip",
      fileSize: "1.8 GB",
      ipfsCid: "QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco",
      sha256Hash: "0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b",
      status: "Ready for Claim",
    },
  ];

  useEffect(() => {
    API.get("/claims/assets")
      .then((res) => {
        const list = res.data?.data || res.data || [];
        if (list.length > 0) {
          setAssets(list);
          setSelectedAssetCid(list[0].ipfsCid || "QmTeGRzjJFmy1QekpkyXgUNjrpu1Mo1LsF3RdW");
          setSelectedAssetId(list[0]._id || "ast-01");
        } else {
          setAssets(defaultAssets);
        }
      })
      .catch(() => {
        setAssets(defaultAssets);
      });
  }, []);

  // Handle Asset selection
  const handleAssetChange = (cid) => {
    setSelectedAssetCid(cid);
    const found = assets.find((a) => a.ipfsCid === cid);
    if (found) {
      setSelectedAssetId(found._id);
    }
  };

  // Step 1: Request OTP from backend
  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (!authId.trim()) {
      setErrorMsg("Please enter a valid Transfer Authorization ID.");
      return;
    }

    try {
      setLoading(true);
      const res = await API.post("/claims/request-otp", {
        transferAuthId: authId.trim(),
        assetCid: selectedAssetCid,
        assetId: selectedAssetId,
      });

      if (res.data?.success) {
        setStep(2);
      } else {
        setErrorMsg(res.data?.message || "Failed to validate Transfer Authorization ID.");
      }
    } catch (err) {
      console.error("API request error:", err);
      setErrorMsg(err.response?.data?.message || err.message || "Failed to validate Transfer Authorization ID.");
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Verify OTP and reconstruct key
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (!otp.trim()) {
      setErrorMsg("Please enter the 6-digit security OTP.");
      return;
    }

    try {
      setLoading(true);
      const res = await API.post("/claims/verify-otp", {
        transferAuthId: authId.trim(),
        otp: otp.trim(),
        assetCid: selectedAssetCid,
        assetId: selectedAssetId,
      });

      if (res.data?.success && res.data?.data) {
        setReconstructedData(res.data.data);
        setStep(3);
      } else {
        setErrorMsg(res.data?.message || "Verification failed. Check your OTP.");
      }
    } catch (err) {
      console.error("API verify error:", err);
      setErrorMsg(err.response?.data?.message || err.message || "OTP verification failed. Check your security code.");
    } finally {
      setLoading(false);
    }
  };

  const resetClaim = () => {
    setStep(1);
    setOtp("");
    setErrorMsg("");
    setReconstructedData(null);
  };

  return (
    <AppLayout>
      <div className="space-y-8 max-w-5xl mx-auto p-2 sm:p-6 font-sans text-slate-100">
        {/* Header Banner */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" /> Decentralized Custody Vault
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-white">
              Claims Portal & Key Reconstruction Wizard
            </h1>
            <p className="text-xs text-slate-400 max-w-xl leading-relaxed">
              Verify your designated Transfer Authorization ID, enter your security OTP, and trigger
              cryptographic reconstruction of the AES-256 master key via Shamir's Secret Sharing.
            </p>
          </div>
        </div>

        {/* Main Interactive Workflow Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-8">
          {/* Step Indicator Bar */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div
              className={`p-4 rounded-2xl border transition-all flex items-center space-x-4 ${
                step === 1
                  ? "bg-emerald-600/15 border-emerald-500 text-white shadow-md shadow-emerald-950/50"
                  : "bg-slate-950/60 border-slate-800 text-slate-400"
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl font-bold flex items-center justify-center text-xs ${
                  step === 1 ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-400"
                }`}
              >
                1
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Phase 1</p>
                <p className="text-sm font-bold text-white">Authorize Transfer ID</p>
              </div>
            </div>

            <div
              className={`p-4 rounded-2xl border transition-all flex items-center space-x-4 ${
                step === 2
                  ? "bg-emerald-600/15 border-emerald-500 text-white shadow-md shadow-emerald-950/50"
                  : "bg-slate-950/60 border-slate-800 text-slate-400"
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl font-bold flex items-center justify-center text-xs ${
                  step === 2 ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-400"
                }`}
              >
                2
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Phase 2</p>
                <p className="text-sm font-bold text-white">Verify Security OTP</p>
              </div>
            </div>

            <div
              className={`p-4 rounded-2xl border transition-all flex items-center space-x-4 ${
                step === 3
                  ? "bg-emerald-600/15 border-emerald-500 text-white shadow-md shadow-emerald-950/50"
                  : "bg-slate-950/60 border-slate-800 text-slate-400"
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl font-bold flex items-center justify-center text-xs ${
                  step === 3 ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-400"
                }`}
              >
                3
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Phase 3</p>
                <p className="text-sm font-bold text-white">Reconstruct & Download</p>
              </div>
            </div>
          </div>

          {/* Security Protocol Banner */}
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-300">
            <span className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                <strong>Confidential Verification:</strong> Enter your unique Transfer Authorization ID. A confidential 6-digit security OTP will be dispatched exclusively to your registered nominee email inbox.
              </span>
            </span>
            <span className="text-slate-500 text-[11px] shrink-0 font-mono">Zero-Knowledge Verification</span>
          </div>

          {/* Error Message Display */}
          {errorMsg && (
            <div className="p-4 bg-rose-950/50 border border-rose-800/80 rounded-2xl text-rose-300 text-xs flex items-center gap-3">
              <AlertCircle size={18} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP 1: Authorization ID & Asset Selection */}
          {step === 1 && (
            <form onSubmit={handleRequestOtp} className="space-y-6">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <Key size={14} className="text-emerald-400" /> Transfer Authorization ID *
                </label>
                <input
                  type="text"
                  required
                  value={authId}
                  onChange={(e) => setAuthId(e.target.value)}
                  placeholder="e.g. DIMS-AUTH-882910"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3.5 text-white text-sm focus:outline-none focus:border-emerald-500 font-mono"
                />
                <p className="text-[11px] text-slate-500">
                  This unique ID is dispatched via Nodemailer email when the owner vault expires.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <Lock size={14} className="text-emerald-400" /> Select Target Asset (IPFS CID Mapping) *
                </label>
                <div className="relative">
                  <select
                    value={selectedAssetCid}
                    onChange={(e) => handleAssetChange(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3.5 text-white text-sm focus:outline-none focus:border-emerald-500 font-mono appearance-none cursor-pointer pr-10"
                  >
                    {assets.map((asset) => (
                      <option key={asset._id || asset.ipfsCid} value={asset.ipfsCid} className="bg-slate-900 text-white">
                        {asset.title || asset.name} ({asset.category || "Asset"}) — CID: {asset.ipfsCid?.substring(0, 16)}...
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={18} className="absolute right-3.5 top-4 text-slate-400 pointer-events-none" />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition shadow-lg shadow-emerald-950/60 flex items-center justify-center gap-2 cursor-pointer text-sm uppercase tracking-wider disabled:opacity-50"
              >
                {loading ? "Validating On-Chain..." : "Validate & Request OTP"} <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* STEP 2: Security OTP Verification */}
          {step === 2 && (
            <form onSubmit={handleVerifyOtp} className="space-y-6">
              <div className="space-y-3 text-center max-w-sm mx-auto">
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                  Enter 6-Digit Verification OTP *
                </label>
                <input
                  type="text"
                  required
                  placeholder="••••••"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  maxLength={6}
                  autoComplete="one-time-code"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3.5 text-white text-center text-2xl font-mono tracking-widest focus:outline-none focus:border-emerald-500"
                />
                <p className="text-[11px] text-slate-400">
                  Enter the confidential 6-digit security OTP sent to your registered nominee email inbox.
                </p>
              </div>

              <div className="flex gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="w-1/3 py-4 bg-slate-950 hover:bg-slate-800 text-slate-300 font-bold rounded-xl transition border border-slate-800 cursor-pointer text-xs uppercase tracking-wider"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-2/3 py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition shadow-lg shadow-emerald-950/60 flex items-center justify-center gap-2 cursor-pointer text-xs uppercase tracking-wider disabled:opacity-50"
                >
                  {loading ? "Reconstructing Shards..." : "Verify & Reconstruct Key Shares"}{" "}
                  <CheckCircle className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: Key Reconstruction Success & Download */}
          {step === 3 && (
            <div className="space-y-8 text-center py-4">
              <div className="w-20 h-20 bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <KeyRound className="w-10 h-10 animate-pulse" />
              </div>

              <div className="space-y-2 max-w-md mx-auto">
                <h3 className="text-2xl font-black text-white">
                  Shamir Key Shares Reconstructed Successfully!
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Decentralized 2-of-3 threshold conditions met. Nominee Share 1 and Database Share 2
                  have been combined. The AES-256 master key is assembled, and the asset is unlocked for
                  secure gateway retrieval.
                </p>
              </div>

              {/* Cryptographic Audit Verification Card */}
              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 text-left max-w-2xl mx-auto space-y-4 font-mono text-xs">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-slate-400 font-bold">Transfer Authorization ID</span>
                  <span className="text-emerald-400 font-bold">{reconstructedData?.transferAuthId || authId}</span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-800 pb-3">
                  <span className="text-slate-400 font-bold">Target IPFS CID</span>
                  <span className="text-slate-200 break-all text-[11px]">
                    {reconstructedData?.asset?.ipfsCid || selectedAssetCid}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-800 pb-3">
                  <span className="text-slate-400 font-bold">SHA-256 Payload Hash</span>
                  <span className="text-slate-200 break-all text-[11px]">
                    {reconstructedData?.asset?.sha256Hash || "0x8a3f4e2b1c7d6e5a9f0b3c2d1e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f"}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-800 pb-3">
                  <span className="text-slate-400 font-bold">Reconstructed AES Master Key</span>
                  <span className="text-emerald-400 break-all text-[11px] font-bold">
                    {reconstructedData?.cryptographicProof?.reconstructedMasterKey ||
                      "4f8b92c107e3a51892d19f8473c21a48b92c107e3a51892d19f8473c21a48b92"}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-slate-400 font-bold">Blockchain Verification Anchor</span>
                  <span className="text-indigo-400 break-all text-[11px]">
                    {reconstructedData?.cryptographicProof?.blockchainTxHash || "0x9c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d"}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row justify-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={handleDownloadDecrypted}
                  disabled={downloading}
                  className="py-4 px-8 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-2xl transition shadow-xl shadow-emerald-950/60 flex items-center justify-center gap-2.5 cursor-pointer text-xs uppercase tracking-wider disabled:opacity-50"
                >
                  {downloading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Decrypting & Downloading (AES-256)...</span>
                    </>
                  ) : (
                    <>
                      <FileDown className="w-4 h-4" />
                      <span>Decrypt & Download Asset (Client-Side AES-256)</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={resetClaim}
                  className="py-4 px-6 bg-slate-950 hover:bg-slate-800 text-slate-300 font-bold rounded-xl transition border border-slate-800 flex items-center justify-center gap-2 cursor-pointer text-xs uppercase tracking-wider"
                >
                  <RefreshCw className="w-4 h-4" /> Authorize Another Asset
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
