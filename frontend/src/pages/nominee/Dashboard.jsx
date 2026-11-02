import React, { useEffect, useState, useCallback, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import AppLayout from "../../components/layout/AppLayout";
import { useAuth } from "../../context/AuthContext";
import {
  getMyNomineeProfile,
  getMyNomineeAssets,
  getMyInheritanceStatus,
  retrieveAndDecryptAsset,
  updateMyProfile,
  getNomineeNotifications,
} from "../../services/nomineeService";
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  triggerDesktopNotification,
} from "../../utils/desktopNotification";
import API from "../../services/api";
import {
  ShieldCheck,
  Lock,
  Unlock,
  KeyRound,
  HardDrive,
  Cpu,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Copy,
  Info,
  Eye,
  Download,
  LogOut,
  RefreshCw,
  Mail,
  Phone,
  User,
  Calendar,
  Clock,
  Bell,
  Settings,
  Check,
  X,
  AlertCircle,
  FolderKanban,
  FileCheck,
  Search,
  Filter,
  Activity,
  Layers,
  Sparkles,
  ChevronRight,
} from "lucide-react";

export default function NomineeDashboard({ initialTab = "overview" }) {
  const { user: authUser, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Tab State: 'overview' | 'assets' | 'inheritance' | 'notifications' | 'profile'
  const [activeTab, setActiveTab] = useState(() => {
    if (location.pathname.includes("/assets")) return "assets";
    if (location.pathname.includes("/inheritance")) return "inheritance";
    if (location.pathname.includes("/notifications")) return "notifications";
    if (location.pathname.includes("/profile")) return "profile";
    return initialTab || "overview";
  });

  // Sync tab with pathname changes
  useEffect(() => {
    if (location.pathname.endsWith("/assets")) setActiveTab("assets");
    else if (location.pathname.endsWith("/inheritance")) setActiveTab("inheritance");
    else if (location.pathname.endsWith("/notifications")) setActiveTab("notifications");
    else if (location.pathname.endsWith("/profile")) setActiveTab("profile");
    else if (location.pathname.endsWith("/nominee")) setActiveTab("overview");
  }, [location.pathname]);

  // Data States (All strictly from MongoDB Atlas API)
  const [profile, setProfile] = useState(null);
  const [ownerInfo, setOwnerInfo] = useState(null);
  const [assets, setAssets] = useState([]);
  const [inheritance, setInheritance] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Asset Search & Filter
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");

  // Asset Decryption & Retrieval Modal
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [retrievalModalOpen, setRetrievalModalOpen] = useState(false);
  const [retrievalStep, setRetrievalStep] = useState("IDLE"); // 'IDLE' | 'CHECKING' | 'SUCCESS' | 'LOCKED' | 'ERROR'
  const [retrievalMessage, setRetrievalMessage] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);

  // Account Settings Form State
  const [settingsForm, setSettingsForm] = useState({
    fullName: "",
    phone: "",
    walletAddress: "",
  });
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState("");
  const [settingsError, setSettingsError] = useState("");

  // Desktop OS Notification State
  const [osPermission, setOsPermission] = useState(() => getNotificationPermission());
  const [osNotificationSupported] = useState(() => isNotificationSupported());
  const seenNotificationIds = useRef(new Set());

  // Copy helpers
  const [copiedText, setCopiedText] = useState(null);

  const copyToClipboard = (text, label = "text") => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 2000);
  };

  // 1. Fetch All Nominee Data from Backend APIs
  const loadNomineeData = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      // Parallel API calls to MongoDB Atlas backed endpoints
      const [profileRes, assetsRes, inheritanceRes, notifRes] = await Promise.all([
        getMyNomineeProfile().catch(() => null),
        getMyNomineeAssets().catch(() => null),
        getMyInheritanceStatus().catch(() => null),
        getNomineeNotifications().catch(() => null),
      ]);

      if (profileRes?.profile) {
        setProfile(profileRes.profile);
        setOwnerInfo(profileRes.owner || null);
        setSettingsForm({
          fullName: profileRes.profile.fullName || "",
          phone: profileRes.profile.phone || "",
          walletAddress: profileRes.profile.walletAddress || "",
        });
      }

      if (assetsRes?.assets) {
        setAssets(assetsRes.assets);
      } else if (Array.isArray(assetsRes)) {
        setAssets(assetsRes);
      }

      if (inheritanceRes) {
        setInheritance(inheritanceRes);
      }

      if (notifRes?.notifications) {
        const list = notifRes.notifications;
        setNotifications(list);

        // Check for new notifications and trigger real desktop OS popup if granted
        if (osPermission === "granted" && list.length > 0) {
          list.forEach((n) => {
            const id = n._id || n.id;
            if (id && !seenNotificationIds.current.has(id) && !n.read) {
              seenNotificationIds.current.add(id);
              triggerDesktopNotification(n.title || "DIMS Estate Alert", {
                body: n.message || "A new digital inheritance update has been registered.",
                tag: `dims-notif-${id}`,
              });
            }
          });
        }
      }
    } catch (err) {
      console.error("Error loading nominee dashboard data:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [osPermission]);

  useEffect(() => {
    loadNomineeData();

    // Auto-refresh interval every 30 seconds for real-time heartbeat and asset sync
    const interval = setInterval(() => {
      loadNomineeData(true);
    }, 30000);

    // Cross-tab broadcast channel listener
    const handleSync = () => {
      console.log("🔄 Cross-tab update detected: reloading nominee dashboard...");
      loadNomineeData(true);
    };
    window.addEventListener("dims-vault-updated", handleSync);

    let channel = null;
    try {
      channel = new BroadcastChannel("dims_vault_sync");
      channel.onmessage = handleSync;
    } catch {}

    return () => {
      clearInterval(interval);
      window.removeEventListener("dims-vault-updated", handleSync);
      if (channel) channel.close();
    };
  }, [loadNomineeData]);

  // Request Desktop OS Notification Permission
  const handleEnableDesktopNotifications = async () => {
    const perm = await requestNotificationPermission();
    setOsPermission(perm);
    if (perm === "granted") {
      triggerDesktopNotification("Desktop Notifications Activated", {
        body: "You will now receive native OS alerts for asset assignments and inheritance status changes.",
      });
    }
  };

  // Test Real Desktop OS Notification Popup
  const handleTestDesktopNotification = () => {
    if (osPermission !== "granted") {
      handleEnableDesktopNotifications();
      return;
    }
    triggerDesktopNotification("DIMS Test Alert: Notification Verified", {
      body: "This is a real desktop notification popup from your Digital Inheritance Management System.",
    });
  };

  // Handle Account Settings Form Submit
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSettingsSaving(true);
    setSettingsSuccess("");
    setSettingsError("");

    try {
      const res = await updateMyProfile(settingsForm);
      if (res?.success) {
        setSettingsSuccess("Your nominee account details have been successfully updated in MongoDB Atlas.");
        if (res.user) {
          setProfile((prev) => ({ ...prev, ...res.user }));
        }
        setTimeout(() => setSettingsSuccess(""), 4000);
      } else {
        setSettingsError(res?.message || "Failed to save profile updates.");
      }
    } catch (err) {
      setSettingsError(err.response?.data?.message || err.message || "Failed to save profile updates.");
    } finally {
      setSettingsSaving(false);
    }
  };

  // 4. Asset Retrieval & Decryption Workflow
  const handleOpenAssetRetrieval = async (asset) => {
    setSelectedAsset(asset);
    setRetrievalModalOpen(true);
    setRetrievalStep("CHECKING");
    setRetrievalMessage("Validating nominee authorization and checking estate inheritance status...");
    setPreviewUrl(null);

    try {
      // Step 1 & 2: Backend check via retrieval endpoint
      const response = await retrieveAndDecryptAsset(asset._id || asset.id, false);

      // Successful decryption! Create Blob preview URL
      const blob = new Blob([response.data], { type: asset.mimeType || "application/octet-stream" });
      const objectUrl = URL.createObjectURL(blob);
      setPreviewUrl(objectUrl);
      setRetrievalStep("SUCCESS");
      setRetrievalMessage("Authentication validated. Shamir SSS shares combined and AES-256-GCM file decrypted successfully!");
    } catch (err) {
      console.warn("Asset retrieval check:", err);
      const status = err.response?.status;
      const data = err.response?.data;

      // Handle JSON error inside Blob response
      if (data instanceof Blob) {
        try {
          const text = await data.text();
          const parsed = JSON.parse(text);
          if (status === 403) {
            setRetrievalStep("LOCKED");
            setRetrievalMessage(parsed.message || "Inheritance conditions have not been satisfied. The estate owner is currently active.");
          } else {
            setRetrievalStep("ERROR");
            setRetrievalMessage(parsed.message || "Unable to decrypt asset.");
          }
          return;
        } catch {}
      }

      if (status === 403) {
        setRetrievalStep("LOCKED");
        setRetrievalMessage(
          data?.message ||
            "Inheritance conditions have not been satisfied. The estate owner's proof-of-life status is ACTIVE."
        );
      } else {
        setRetrievalStep("ERROR");
        setRetrievalMessage(
          data?.message || err.message || "Asset retrieval and Shamir key reconstruction failed."
        );
      }
    }
  };

  const [downloadingId, setDownloadingId] = useState(null);

  // Direct download of decrypted file
  const handleDownloadDecryptedFile = async (asset = null) => {
    const target = asset || selectedAsset;
    if (!target) return;
    const assetId = target._id || target.id;
    setDownloading(true);
    setDownloadingId(assetId);

    try {
      const response = await retrieveAndDecryptAsset(assetId, true);

      // Verify response is not an error JSON packaged into a blob
      if (response.data instanceof Blob && response.data.type && response.data.type.includes("json")) {
        const text = await response.data.text();
        const parsed = JSON.parse(text);
        throw new Error(parsed.message || "Decryption failed on server.");
      }

      // Extract real original filename from Content-Disposition header
      let downloadFilename = target.originalFileName || target.fileName || target.title || target.name || "decrypted_document";
      const disposition = response.headers ? (response.headers["content-disposition"] || response.headers["Content-Disposition"]) : null;
      if (disposition && disposition.includes("filename=")) {
        const match = disposition.match(/filename\*?=['"]?(?:UTF-\d['"]*)?([^;\r\n"']*)['"]?/i);
        if (match && match[1]) {
          downloadFilename = decodeURIComponent(match[1]);
        }
      }

      const mimeType = (response.headers && response.headers["content-type"]) || target.mimeType || "application/octet-stream";
      const blob = new Blob([response.data], { type: mimeType });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", downloadFilename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Download decrypted asset error:", err);
      let errorMsg = err.message || "Unable to download decrypted asset.";
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          errorMsg = parsed.message || errorMsg;
        } catch {}
      } else if (err.response?.data?.message) {
        errorMsg = err.response.data.message;
      }
      alert(`Download Notice: ${errorMsg}`);
    } finally {
      setDownloading(false);
      setDownloadingId(null);
    }
  };

  // Direct download button handler from card
  const handleDirectDownload = async (asset, e) => {
    if (e) e.stopPropagation();
    if (asset.inheritanceAvailability !== "AVAILABLE") {
      handleOpenAssetRetrieval(asset);
      return;
    }
    await handleDownloadDecryptedFile(asset);
  };

  // Filtered Assets list
  const filteredAssets = assets.filter((asset) => {
    const matchesSearch =
      (asset.name || asset.title || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (asset.description || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (asset.category || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (asset.ipfsCid || "").toLowerCase().includes(searchQuery.toLowerCase());

    const matchesCategory =
      selectedCategory === "ALL" || (asset.category || "").toUpperCase() === selectedCategory.toUpperCase();

    return matchesSearch && matchesCategory;
  });

  const categories = ["ALL", "GENERAL", "LEGAL", "FINANCIAL", "MEDIA"];

  // Helper date formatter
  const formatDate = (dateVal) => {
    if (!dateVal) return "N/A";
    try {
      return new Date(dateVal).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return String(dateVal);
    }
  };

  // Format file size
  const formatFileSize = (bytes) => {
    if (!bytes || bytes === 0) return "Unknown size";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  };

  // Normalize inheritance status badge
  const inheritanceStatusNormalized = (inheritance?.status || "ACTIVE").toUpperCase();
  const isInheritanceAvailable =
    inheritanceStatusNormalized === "AVAILABLE" ||
    inheritanceStatusNormalized === "INHERITED" ||
    inheritanceStatusNormalized === "TRIGGERED";

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto space-y-8 font-sans text-slate-100 pb-16">
        {/* Top Header / Welcome Banner */}
        <div className="relative overflow-hidden bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl">
          <div className="absolute top-0 right-0 -mt-10 -mr-10 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold uppercase tracking-wider">
                <ShieldCheck size={14} /> Registered Beneficiary Dashboard
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                Welcome, {profile?.fullName || authUser?.fullName || authUser?.name || "Nominee"} 👋
              </h1>
              <p className="text-slate-400 text-xs sm:text-sm max-w-2xl leading-relaxed">
                You are registered as designated beneficiary in the Digital Inheritance Management System (DIMS).
                Assets assigned by your estate owner are custodied using authenticated AES-256-GCM encryption,
                Shamir's Secret Sharing (2-of-3 threshold), and IPFS decentralized storage.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => loadNomineeData(true)}
                disabled={refreshing}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition flex items-center gap-2 border border-slate-700 cursor-pointer"
                title="Refresh from MongoDB Atlas"
              >
                <RefreshCw size={14} className={refreshing ? "animate-spin text-emerald-400" : ""} />
                <span>{refreshing ? "Syncing..." : "Sync Vault"}</span>
              </button>

              <button
                onClick={() => setActiveTab("notifications")}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition flex items-center gap-2 border border-slate-700 relative cursor-pointer"
              >
                <Bell size={14} />
                <span>Alerts</span>
                {notifications.filter((n) => !n.read).length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                )}
              </button>

              <button
                onClick={() => setActiveTab("profile")}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-2 shadow-lg shadow-emerald-950/50 cursor-pointer"
              >
                <User size={14} />
                <span>My Profile</span>
              </button>
            </div>
          </div>

          {/* Quick Tab Switcher Navigation Bar */}
          <div className="flex items-center gap-2 mt-8 pt-6 border-t border-slate-800/80 overflow-x-auto pb-1 text-xs">
            <button
              onClick={() => setActiveTab("overview")}
              className={`px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === "overview"
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-950/40"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <Activity size={15} /> Dashboard Overview
            </button>

            <button
              onClick={() => setActiveTab("assets")}
              className={`px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === "assets"
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-950/40"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <FolderKanban size={15} /> Assigned Assets ({assets.length})
            </button>

            <button
              onClick={() => setActiveTab("inheritance")}
              className={`px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === "inheritance"
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-950/40"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <ShieldCheck size={15} /> Inheritance Status
              <span
                className={`text-[9px] uppercase px-2 py-0.5 rounded-full ${
                  isInheritanceAvailable
                    ? "bg-emerald-500/20 text-emerald-300"
                    : inheritanceStatusNormalized === "INACTIVE"
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-sky-500/20 text-sky-300"
                }`}
              >
                {inheritanceStatusNormalized}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("notifications")}
              className={`px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === "notifications"
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-950/40"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <Bell size={15} /> Notifications
              {notifications.filter((n) => !n.read).length > 0 && (
                <span className="bg-emerald-500 text-slate-950 text-[10px] font-black px-1.5 py-0.2 rounded-full">
                  {notifications.filter((n) => !n.read).length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab("profile")}
              className={`px-4 py-2 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                activeTab === "profile"
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-950/40"
                  : "text-slate-400 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              <Settings size={15} /> Nominee Profile & Settings
            </button>
          </div>
        </div>

        {/* ========================================================
            TAB 1: DASHBOARD OVERVIEW
        ======================================================== */}
        {activeTab === "overview" && (
          <div className="space-y-8">
            {/* System Metrics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {/* Card 1: Assigned Assets */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-2">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider">Assigned Assets</span>
                  <FolderKanban size={18} className="text-emerald-400" />
                </div>
                <p className="text-3xl font-black text-white">{assets.length}</p>
                <p className="text-xs text-slate-400">
                  {assets.filter((a) => a.inheritanceAvailability === "AVAILABLE").length} available for decryption
                </p>
              </div>

              {/* Card 2: Estate Inheritance State */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-2">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider">Inheritance Status</span>
                  <Activity size={18} className="text-indigo-400" />
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      isInheritanceAvailable
                        ? "bg-emerald-400 animate-pulse"
                        : inheritanceStatusNormalized === "INACTIVE"
                        ? "bg-amber-400 animate-pulse"
                        : "bg-sky-400"
                    }`}
                  />
                  <p className="text-xl font-black text-white">{inheritanceStatusNormalized}</p>
                </div>
                <p className="text-xs text-slate-400">
                  {isInheritanceAvailable
                    ? "Access Authorized"
                    : inheritanceStatusNormalized === "INACTIVE"
                    ? "Inactivity sequence in progress"
                    : "Owner proof-of-life active"}
                </p>
              </div>

              {/* Card 3: Connected Owner */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-2">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider">Connected Owner</span>
                  <User size={18} className="text-amber-400" />
                </div>
                <p className="text-base font-bold text-white truncate">
                  {ownerInfo?.fullName || inheritance?.owner?.fullName || "Linked Estate Owner"}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {ownerInfo?.email || inheritance?.owner?.email || "Synced in MongoDB Atlas"}
                </p>
              </div>

              {/* Card 4: Security Scheme */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-2">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="text-xs font-bold uppercase tracking-wider">Cryptographic Scheme</span>
                  <KeyRound size={18} className="text-sky-400" />
                </div>
                <p className="text-base font-bold text-white">Shamir SSS + AES-256</p>
                <p className="text-xs text-slate-400">2-of-3 Threshold & Pinata IPFS</p>
              </div>
            </div>

            {/* Quick Status Bar: Dead Man's Switch Status */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase text-slate-400 tracking-wider">
                    Dead Man's Switch Monitor:
                  </span>
                  <span
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                      isInheritanceAvailable
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                        : "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                    }`}
                  >
                    {isInheritanceAvailable ? "Conditions Satisfied" : "Active Inactivity Monitoring"}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Owner Heartbeat Check-in Interval:{" "}
                  <strong>{inheritance?.deadMansSwitch?.thresholdSeconds || 120} seconds</strong> • Warnings logged:{" "}
                  <strong>{inheritance?.deadMansSwitch?.warningCount || 0} / 3</strong>
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => setActiveTab("inheritance")}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Activity size={14} className="text-emerald-400" /> View Protocol Details
                </button>
              </div>
            </div>

            {/* Recent Assigned Assets Preview */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-white flex items-center gap-2">
                    <FolderKanban size={18} className="text-emerald-400" /> Assigned Digital Assets
                  </h3>
                  <p className="text-xs text-slate-400">
                    Encrypted files assigned exclusively to your registered nominee email.
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab("assets")}
                  className="text-xs font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer"
                >
                  View All ({assets.length}) <ArrowRight size={14} />
                </button>
              </div>

              {loading ? (
                <div className="p-12 text-center bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-xs">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto text-emerald-400 mb-2" />
                  Loading assigned assets from MongoDB Atlas...
                </div>
              ) : assets.length === 0 ? (
                <div className="p-10 text-center bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-xs space-y-2">
                  <p className="font-semibold text-slate-300">No assets currently assigned to this account.</p>
                  <p className="text-[11px] max-w-md mx-auto">
                    When your asset owner uploads an encrypted file and assigns it to your email (
                    <strong>{profile?.email || authUser?.email}</strong>), it will automatically appear here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {assets.slice(0, 3).map((asset) => (
                    <div
                      key={asset._id || asset.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between hover:border-emerald-500/40 transition group"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between">
                          <div className="p-2.5 bg-slate-800 text-emerald-400 rounded-xl group-hover:bg-emerald-500/20 transition">
                            <FileText size={20} />
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                            {asset.category || "General"}
                          </span>
                        </div>

                        <div>
                          <h4 className="text-sm font-bold text-white group-hover:text-emerald-300 transition line-clamp-1">
                            {asset.name || asset.title || "Digital Asset"}
                          </h4>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {asset.mimeType} • {formatFileSize(asset.fileSize)}
                          </p>
                        </div>

                        {asset.description && (
                          <p className="text-[11px] text-slate-400 line-clamp-2 italic">
                            "{asset.description}"
                          </p>
                        )}
                      </div>

                      <div className="pt-4 border-t border-slate-800/80 mt-4 flex items-center justify-between">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            asset.inheritanceAvailability === "AVAILABLE"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {asset.inheritanceAvailability === "AVAILABLE" ? "Available" : "Locked (Active)"}
                        </span>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleOpenAssetRetrieval(asset)}
                            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-lg transition flex items-center gap-1 cursor-pointer"
                            title="Inspect Details"
                          >
                            <Eye size={12} /> View
                          </button>
                          <button
                            onClick={(e) => handleDirectDownload(asset, e)}
                            disabled={downloadingId === (asset._id || asset.id)}
                            className={`px-3 py-1.5 font-bold text-xs rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-md ${
                              asset.inheritanceAvailability === "AVAILABLE"
                                ? "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/40"
                                : "bg-amber-600/80 hover:bg-amber-500 text-white shadow-amber-950/40"
                            }`}
                          >
                            {downloadingId === (asset._id || asset.id) ? (
                              <>
                                <RefreshCw size={12} className="animate-spin" /> Decrypting...
                              </>
                            ) : asset.inheritanceAvailability === "AVAILABLE" ? (
                              <>
                                <Download size={12} /> Decrypt & Download
                              </>
                            ) : (
                              <>
                                <Lock size={12} /> Check Access
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 2: ASSIGNED DIGITAL ASSETS
        ======================================================== */}
        {activeTab === "assets" && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <FolderKanban size={20} className="text-emerald-400" /> Assigned Digital Assets
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Securely stored on Pinata IPFS and assigned exclusively to {profile?.email || authUser?.email}.
                </p>
              </div>

              {/* Search & Filter Controls */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by title, CID..."
                    className="bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-xl p-1">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3 py-1 text-[10px] font-bold uppercase rounded-lg transition cursor-pointer ${
                        selectedCategory === cat
                          ? "bg-emerald-600 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Asset Table or Empty State */}
            {loading ? (
              <div className="p-16 text-center bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-sm">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-emerald-400 mb-2" />
                Querying MongoDB Atlas for assigned assets...
              </div>
            ) : filteredAssets.length === 0 ? (
              <div className="p-16 text-center bg-slate-900 border border-slate-800 rounded-2xl space-y-3">
                <FolderKanban size={36} className="mx-auto text-slate-600" />
                <h3 className="text-base font-bold text-white">No Assets Found</h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  {assets.length === 0
                    ? `No digital assets have been assigned to your nominee email (${profile?.email || authUser?.email}) yet. Once your estate owner uploads an asset, it will immediately appear here.`
                    : "No assets match your search or category filter."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredAssets.map((asset) => {
                  const isAvailable = asset.inheritanceAvailability === "AVAILABLE";

                  return (
                    <div
                      key={asset._id || asset.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col justify-between hover:border-emerald-500/50 transition duration-300 group"
                    >
                      <div className="space-y-4">
                        <div className="flex items-start justify-between">
                          <div className="p-3 bg-slate-800 text-emerald-400 rounded-xl group-hover:bg-emerald-500/20 transition">
                            <FileText size={22} />
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                            {asset.category || "General"}
                          </span>
                        </div>

                        <div>
                          <h3 className="text-base font-bold text-white group-hover:text-emerald-300 transition line-clamp-1">
                            {asset.name || asset.title || "Assigned Asset"}
                          </h3>
                          <p className="text-xs text-slate-400 mt-1">
                            {asset.originalFileName || "asset.bin"} • {formatFileSize(asset.fileSize)}
                          </p>
                        </div>

                        {asset.description && (
                          <div className="p-2.5 bg-slate-950/80 rounded-xl border border-slate-800 text-[11px] text-slate-300">
                            <span className="text-slate-500 font-bold uppercase block text-[9px] mb-0.5">Description / Notes:</span>
                            {asset.description}
                          </div>
                        )}

                        {/* Owner Information */}
                        <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800/80 space-y-1 text-[11px]">
                          <div className="flex items-center justify-between text-slate-400">
                            <span className="text-slate-500 font-bold uppercase text-[9px]">Estate Owner:</span>
                            <span className="font-semibold text-slate-200">
                              {asset.ownerName || ownerInfo?.fullName || "Verified Owner"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-400">
                            <span className="text-slate-500 font-bold uppercase text-[9px]">Upload Date:</span>
                            <span className="text-slate-300">{formatDate(asset.createdAt)}</span>
                          </div>
                        </div>

                        {/* IPFS CID Snippet */}
                        {asset.ipfsCid && (
                          <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-slate-500 font-bold uppercase">
                              <span>Pinata IPFS CID</span>
                              <button
                                onClick={() => copyToClipboard(asset.ipfsCid, asset.ipfsCid)}
                                className="hover:text-emerald-400 transition cursor-pointer flex items-center gap-1"
                              >
                                {copiedText === asset.ipfsCid ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                                <span>{copiedText === asset.ipfsCid ? "Copied" : "Copy"}</span>
                              </button>
                            </div>
                            <p className="font-mono text-xs text-slate-300 truncate">{asset.ipfsCid}</p>
                          </div>
                        )}
                      </div>

                      {/* Bottom Retrieval CTA */}
                      <div className="pt-4 border-t border-slate-800/80 mt-5 flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isAvailable ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                            }`}
                          />
                          <span className="text-xs font-semibold text-slate-300">
                            {isAvailable ? "Ready to Decrypt" : "Owner Active (Locked)"}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleOpenAssetRetrieval(asset)}
                            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye size={13} /> View Status
                          </button>
                          <button
                            onClick={(e) => handleDirectDownload(asset, e)}
                            disabled={downloadingId === (asset._id || asset.id)}
                            className={`px-3.5 py-1.5 font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-md ${
                              isAvailable
                                ? "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/50"
                                : "bg-amber-600/80 hover:bg-amber-500 text-white shadow-amber-950/50"
                            }`}
                          >
                            {downloadingId === (asset._id || asset.id) ? (
                              <>
                                <RefreshCw size={13} className="animate-spin" /> Decrypting...
                              </>
                            ) : isAvailable ? (
                              <>
                                <Download size={13} /> Decrypt & Download
                              </>
                            ) : (
                              <>
                                <Lock size={13} /> Check Access
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ========================================================
            TAB 3: INHERITANCE STATUS & DEAD MAN'S SWITCH
        ======================================================== */}
        {activeTab === "inheritance" && (
          <div className="space-y-8">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <ShieldCheck size={20} className="text-emerald-400" /> Live Inheritance & Dead Man's Switch Protocol
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Cryptographic condition verification tracking owner activity, warning sequence, and smart contract state.
              </p>
            </div>

            {/* Main Status Hero Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden">
              <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Estate Inheritance Condition:
                    </span>
                    <span
                      className={`text-xs font-extrabold px-3 py-1 rounded-full uppercase tracking-wider ${
                        isInheritanceAvailable
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                          : inheritanceStatusNormalized === "INACTIVE"
                          ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                          : "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                      }`}
                    >
                      {inheritanceStatusNormalized}
                    </span>
                  </div>

                  <h3 className="text-2xl font-black text-white">
                    {isInheritanceAvailable
                      ? "Inheritance Access Authorized & Activated"
                      : inheritanceStatusNormalized === "INACTIVE"
                      ? "Owner Check-In Overdue (Warning Sequence Active)"
                      : "Estate Owner Active — Vault in Safe Custody"}
                  </h3>

                  <p className="text-slate-400 text-xs sm:text-sm max-w-2xl leading-relaxed">
                    {isInheritanceAvailable
                      ? "Owner has transitioned to INACTIVE according to configured proof-of-life parameters. Shamir's Secret Sharing (2-of-3 threshold) key reconstruction is authorized for your assigned assets."
                      : inheritanceStatusNormalized === "INACTIVE"
                      ? "The asset owner has missed scheduled check-ins. When 3 consecutive warnings are reached without biometric confirmation, master encryption keys will be released automatically."
                      : "The estate owner is currently active under proof-of-life monitoring. Assets are securely encrypted on IPFS and cannot be decrypted without verified inheritance activation."}
                  </p>
                </div>

                <div className="bg-slate-950 p-5 rounded-2xl border border-slate-800 text-center min-w-[220px] space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Proof-of-Life Inactivity
                  </span>
                  <div className="text-2xl font-black font-mono text-emerald-400">
                    {inheritance?.deadMansSwitch?.secondsSinceLastHeartbeat || 0}s
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Threshold: {inheritance?.deadMansSwitch?.thresholdSeconds || 120}s
                  </p>
                </div>
              </div>
            </div>

            {/* 3 Possible States Explanation & Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* State 1: ACTIVE */}
              <div
                className={`p-6 rounded-2xl border transition ${
                  inheritanceStatusNormalized === "ACTIVE"
                    ? "bg-slate-900 border-sky-500/40 shadow-lg shadow-sky-950/30"
                    : "bg-slate-950/60 border-slate-800/80 opacity-70"
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                    <Activity size={14} /> State 1: ACTIVE
                  </span>
                  {inheritanceStatusNormalized === "ACTIVE" && (
                    <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
                  )}
                </div>
                <h4 className="text-sm font-bold text-white mb-1">Owner Account Active</h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Owner regularly performs biometric face check-ins or dashboard activity.
                  All assigned assets remain locked and encrypted. Unauthorized decryption is strictly prevented.
                </p>
              </div>

              {/* State 2: INACTIVE */}
              <div
                className={`p-6 rounded-2xl border transition ${
                  inheritanceStatusNormalized === "INACTIVE"
                    ? "bg-slate-900 border-amber-500/40 shadow-lg shadow-amber-950/30"
                    : "bg-slate-950/60 border-slate-800/80 opacity-70"
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Clock size={14} /> State 2: INACTIVE
                  </span>
                  {inheritanceStatusNormalized === "INACTIVE" && (
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  )}
                </div>
                <h4 className="text-sm font-bold text-white mb-1">Inactivity Triggered</h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Heartbeat check-in overdue past threshold. The background cron issues 3 tiered warnings.
                  Current warnings issued:{" "}
                  <strong>{inheritance?.deadMansSwitch?.warningCount || 0} / 3</strong>.
                </p>
              </div>

              {/* State 3: AVAILABLE */}
              <div
                className={`p-6 rounded-2xl border transition ${
                  isInheritanceAvailable
                    ? "bg-slate-900 border-emerald-500/40 shadow-lg shadow-emerald-950/30"
                    : "bg-slate-950/60 border-slate-800/80 opacity-70"
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 size={14} /> State 3: AVAILABLE
                  </span>
                  {isInheritanceAvailable && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  )}
                </div>
                <h4 className="text-sm font-bold text-white mb-1">Inheritance Access Granted</h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  3 warnings reached or expiration confirmed. Shamir SSS Share 2 is unlocked from MongoDB,
                  enabling 2-of-3 key reconstruction and direct decrypted asset viewing and download.
                </p>
              </div>
            </div>

            {/* Blockchain & Smart Contract Parity */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu size={18} className="text-indigo-400" />
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    Solidity Smart Contract Integration (Ganache)
                  </h3>
                </div>
                <span
                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                    inheritance?.blockchain?.online
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                  }`}
                >
                  {inheritance?.blockchain?.online ? "Ganache RPC Online" : "Simulated Fallback Mode"}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs font-mono">
                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
                  <span className="text-[10px] text-slate-500 uppercase block font-sans">Contract Address</span>
                  <p className="text-slate-300 truncate" title={inheritance?.blockchain?.contractAddress}>
                    {inheritance?.blockchain?.contractAddress || "0x45B3F9...CDd"}
                  </p>
                </div>

                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
                  <span className="text-[10px] text-slate-500 uppercase block font-sans">Chain ID</span>
                  <p className="text-slate-300">{inheritance?.blockchain?.chainId || "1337 (Local Ganache)"}</p>
                </div>

                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
                  <span className="text-[10px] text-slate-500 uppercase block font-sans">Owner Wallet</span>
                  <p className="text-slate-300 truncate">
                    {ownerInfo?.walletAddress || inheritance?.owner?.walletAddress || "0x0000...0000"}
                  </p>
                </div>

                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
                  <span className="text-[10px] text-slate-500 uppercase block font-sans">Latest Block</span>
                  <p className="text-emerald-400 font-bold">{inheritance?.blockchain?.latestBlock || "Synced"}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 4: NOTIFICATIONS & DESKTOP OS POPUP
        ======================================================== */}
        {activeTab === "notifications" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <Bell size={20} className="text-emerald-400" /> Estate Notifications
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Real-time alerts for asset assignments, heartbeat warnings, and inheritance status changes.
                </p>
              </div>

              {/* Desktop OS Notification Toggle & Test */}
              <div className="flex items-center gap-2">
                {osPermission === "granted" ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
                      <CheckCircle2 size={13} /> OS Desktop Notifications Active
                    </span>
                    <button
                      onClick={handleTestDesktopNotification}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl transition cursor-pointer border border-slate-700"
                    >
                      Test OS Popup
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={handleEnableDesktopNotifications}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 shadow-md shadow-emerald-950/50 cursor-pointer"
                  >
                    <Bell size={13} /> Enable Desktop OS Notifications
                  </button>
                )}
              </div>
            </div>

            {/* Notifications List */}
            {notifications.length === 0 ? (
              <div className="p-16 text-center bg-slate-900 border border-slate-800 rounded-2xl space-y-2">
                <Bell size={32} className="mx-auto text-slate-600" />
                <h3 className="text-sm font-bold text-white">No Notifications</h3>
                <p className="text-xs text-slate-400">You are all caught up with your estate updates.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {notifications.map((n) => (
                  <div
                    key={n._id || n.id}
                    className={`p-4 rounded-2xl border transition flex items-start gap-4 ${
                      n.read
                        ? "bg-slate-900/60 border-slate-800/60 text-slate-400"
                        : "bg-slate-900 border-slate-800 text-white shadow-lg shadow-slate-950/40"
                    }`}
                  >
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        n.type === "asset"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : n.type === "warning"
                          ? "bg-amber-500/10 text-amber-400"
                          : "bg-indigo-500/10 text-indigo-400"
                      }`}
                    >
                      <Bell size={18} />
                    </div>

                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-white">{n.title || "Estate Notification"}</h4>
                        <span className="text-[10px] text-slate-500 font-mono">{formatDate(n.createdAt)}</span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ========================================================
            TAB 5: NOMINEE PROFILE & ACCOUNT SETTINGS
        ======================================================== */}
        {activeTab === "profile" && (
          <div className="space-y-8">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <User size={20} className="text-emerald-400" /> Nominee Profile & Account Settings
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Actual registered account information retrieved from MongoDB Atlas.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* Profile Card (Left) */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-6">
                <div className="text-center space-y-2">
                  <div className="w-20 h-20 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-3xl flex items-center justify-center mx-auto shadow-inner text-2xl font-black">
                    {profile?.fullName ? profile.fullName.charAt(0).toUpperCase() : "N"}
                  </div>
                  <h3 className="text-lg font-bold text-white">{profile?.fullName || "Trusted Nominee"}</h3>
                  <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    Role: {profile?.role || "NOMINEE"}
                  </span>
                </div>

                <div className="space-y-3 pt-4 border-t border-slate-800 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 flex items-center gap-1.5 font-semibold">
                      <Mail size={13} /> Email:
                    </span>
                    <span className="font-mono text-slate-200">{profile?.email || authUser?.email || "N/A"}</span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 flex items-center gap-1.5 font-semibold">
                      <Phone size={13} /> Phone:
                    </span>
                    <span className="text-slate-200">{profile?.phone || "Not configured"}</span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 flex items-center gap-1.5 font-semibold">
                      <Calendar size={13} /> Registered:
                    </span>
                    <span className="text-slate-200">{formatDate(profile?.createdAt)}</span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 flex items-center gap-1.5 font-semibold">
                      <User size={13} /> Linked Owner:
                    </span>
                    <span className="text-emerald-400 font-semibold truncate max-w-[160px]">
                      {ownerInfo?.fullName || inheritance?.owner?.fullName || "Assigned by Owner"}
                    </span>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-800">
                  <button
                    onClick={() => {
                      logout();
                      navigate("/login");
                    }}
                    className="w-full py-2.5 bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/50 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut size={14} /> Exit Nominee Session
                  </button>
                </div>
              </div>

              {/* Account Settings Form (Right) */}
              <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Settings size={18} className="text-emerald-400" /> Update Account Settings
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Update your registered contact info in MongoDB Atlas.
                  </p>
                </div>

                {settingsSuccess && (
                  <div className="p-3.5 bg-emerald-950/50 border border-emerald-800/80 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span>{settingsSuccess}</span>
                  </div>
                )}

                {settingsError && (
                  <div className="p-3.5 bg-rose-950/50 border border-rose-800/80 rounded-xl text-rose-300 text-xs flex items-center gap-2">
                    <AlertCircle size={16} className="shrink-0" />
                    <span>{settingsError}</span>
                  </div>
                )}

                <form onSubmit={handleSaveSettings} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={settingsForm.fullName}
                      onChange={(e) => setSettingsForm((prev) => ({ ...prev, fullName: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-xs focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Email Address (Read-only identifier)
                    </label>
                    <input
                      type="email"
                      disabled
                      value={profile?.email || authUser?.email || ""}
                      className="w-full bg-slate-950/60 border border-slate-800/50 rounded-xl px-4 py-2.5 text-slate-400 text-xs cursor-not-allowed font-mono"
                    />
                    <p className="text-[10px] text-slate-500">
                      Estate assets are bound to this registered email address.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                        Phone Number
                      </label>
                      <input
                        type="text"
                        value={settingsForm.phone}
                        onChange={(e) => setSettingsForm((prev) => ({ ...prev, phone: e.target.value }))}
                        placeholder="+1 (555) 000-0000"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-xs focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                        Ethereum Wallet Address
                      </label>
                      <input
                        type="text"
                        value={settingsForm.walletAddress}
                        onChange={(e) => setSettingsForm((prev) => ({ ...prev, walletAddress: e.target.value }))}
                        placeholder="0x..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-xs focus:outline-none focus:border-emerald-500 font-mono"
                      />
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={settingsSaving}
                      className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition shadow-lg shadow-emerald-950/60 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {settingsSaving ? "Saving to MongoDB..." : "Save Account Settings"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            MODAL: ASSET RETRIEVAL & DECRYPTION FLOW
        ======================================================== */}
        {retrievalModalOpen && selectedAsset && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl relative space-y-6">
              <button
                onClick={() => {
                  setRetrievalModalOpen(false);
                  if (previewUrl) URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="absolute top-5 right-5 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                <X size={18} />
              </button>

              <div className="space-y-2">
                <div className="w-12 h-12 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-2xl flex items-center justify-center">
                  {retrievalStep === "SUCCESS" ? (
                    <Unlock size={24} />
                  ) : retrievalStep === "LOCKED" ? (
                    <Lock size={24} />
                  ) : (
                    <KeyRound size={24} />
                  )}
                </div>
                <h3 className="text-xl font-black text-white">{selectedAsset.name || selectedAsset.title}</h3>
                <p className="text-xs text-slate-400">
                  Category: <span className="text-indigo-400 font-semibold">{selectedAsset.category}</span> • MIME:{" "}
                  {selectedAsset.mimeType}
                </p>
              </div>

              {/* Status / Step Message Box */}
              <div
                className={`p-4 rounded-xl border text-xs space-y-2 ${
                  retrievalStep === "SUCCESS"
                    ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                    : retrievalStep === "LOCKED"
                    ? "bg-amber-950/40 border-amber-500/40 text-amber-300"
                    : retrievalStep === "ERROR"
                    ? "bg-rose-950/40 border-rose-500/40 text-rose-300"
                    : "bg-slate-950 border-slate-800 text-slate-300"
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  {retrievalStep === "CHECKING" && <RefreshCw size={14} className="animate-spin text-sky-400" />}
                  {retrievalStep === "SUCCESS" && <CheckCircle2 size={16} className="text-emerald-400" />}
                  {retrievalStep === "LOCKED" && <Lock size={16} className="text-amber-400" />}
                  {retrievalStep === "ERROR" && <AlertCircle size={16} className="text-rose-400" />}
                  <span>
                    {retrievalStep === "CHECKING"
                      ? "Verifying Inheritance Conditions..."
                      : retrievalStep === "SUCCESS"
                      ? "Decryption Complete (AES-256 Validated)"
                      : retrievalStep === "LOCKED"
                      ? "Asset Locked: Inheritance Not Satisfied"
                      : "Retrieval Notice"}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed">{retrievalMessage}</p>
              </div>

              {/* 6-Step Cryptographic Verification Checklist */}
              <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800/80 space-y-2 text-[11px]">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">
                  Security Protocol Checklist:
                </span>
                <div className="grid grid-cols-1 gap-1.5 text-slate-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-emerald-400" />
                    <span>1. Nominee JWT Authorization Verified</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {retrievalStep === "LOCKED" ? (
                      <X size={13} className="text-amber-400" />
                    ) : (
                      <CheckCircle2 size={13} className="text-emerald-400" />
                    )}
                    <span>2. Dead Man's Switch Condition Check</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-emerald-400" />
                    <span>3. Pinata IPFS Encrypted Payload Fetch</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-emerald-400" />
                    <span>4. Shamir's Secret Sharing (2-of-3) Key Reconstruction</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-emerald-400" />
                    <span>5. AES-256-GCM Authenticated Decryption</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-emerald-400" />
                    <span>6. Secure Client Delivery (No Master Keys Exposed)</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  onClick={() => {
                    setRetrievalModalOpen(false);
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Close
                </button>

                {retrievalStep === "SUCCESS" && (
                  <button
                    onClick={handleDownloadDecryptedFile}
                    disabled={downloading}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-2 shadow-lg shadow-emerald-950/60 cursor-pointer disabled:opacity-50"
                  >
                    <Download size={14} />
                    <span>{downloading ? "Downloading..." : "Download Decrypted Asset"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
