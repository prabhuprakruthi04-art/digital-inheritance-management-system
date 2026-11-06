import React, { useEffect } from "react";
import { useLocation } from "react-router-dom";
import Navbar from "./Navbar";
import Sidebar from "./Sidebar";

export default function AppLayout({ children }) {
  const location = useLocation();
  const isNomineeRoute = location.pathname.startsWith("/nominee");

  // AUTOMATIC SESSION CLEANUP ON USER SWITCH (Judge-proof & Zero-touch)
  useEffect(() => {
    const currentUser = JSON.parse(localStorage.getItem("user") || "{}");
    const currentUserId = currentUser._id || currentUser.id || currentUser.email;

    if (currentUserId) {
      const lastActiveUserId = localStorage.getItem("last_logged_in_user_id");

      // If a different user logs in, automatically wipe old biometric flags so they start fresh
      if (lastActiveUserId && lastActiveUserId !== currentUserId) {
        localStorage.removeItem("face_enrolled");
        localStorage.removeItem("face_descriptor");
        localStorage.removeItem("last_heartbeat");
        localStorage.removeItem("heartbeat_history");
      }

      // Track the current user ID
      localStorage.setItem("last_logged_in_user_id", currentUserId);
    }
  }, []);

  return (
    <div
      className={`flex min-h-screen font-sans transition-colors duration-300 ${
        isNomineeRoute
          ? "bg-slate-950 text-slate-100 selection:bg-emerald-500 selection:text-white"
          : "bg-slate-100 text-slate-900"
      }`}
    >
      {/* Dynamic Navigation Sidebar */}
      <Sidebar />

      {/* Main Canvas & Content View */}
      <div className="flex-1 min-h-screen flex flex-col overflow-x-hidden">
        <Navbar isNomineeRoute={isNomineeRoute} />
        <main className={`p-6 md:p-8 flex-1 ${isNomineeRoute ? "bg-slate-950" : "bg-slate-100"}`}>
          {children}
        </main>
      </div>
    </div>
  );
}