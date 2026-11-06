
import { Routes, Route, Navigate } from "react-router-dom";

// Shared Auth Pages
import Login from "./pages/shared/Login";
import Register from "./pages/shared/Register";

// Owner Pages
import OwnerDashboard from "./pages/owner/dashboard/Dashboard";
import OwnerNominees from "./pages/owner/nominees/Nominees";
import AddNominee from "./pages/owner/nominees/AddNominee";
import EditNominee from "./pages/owner/nominees/EditNominee";
import OwnerAssets from "./pages/owner/assets/Assets";
import AddAsset from "./pages/owner/assets/AddAsset";
import OwnerDocuments from "./pages/owner/assets/Documents";
import HeartbeatDashboard from "./pages/owner/heartbeat/HeartbeatDashboard";
import OwnerSettings from "./pages/owner/settings/Settings";

// Face Biometric Pages
import FaceEnrollment from "./pages/FaceEnrollment";
import FaceVerification from "./pages/FaceVerification";

// Nominee Pages
import NomineeDashboard from "./pages/nominee/Dashboard";
import NomineeClaims from "./pages/nominee/Claims";

// Check whether the logged-in user is a nominee
const isNomineeUser = () => {
  const userString = localStorage.getItem("user");

  if (!userString) return false;

  try {
    const user = JSON.parse(userString);

    const role = (user.role || "").toLowerCase().trim();
    const email = (user.email || user.userEmail || "")
      .toLowerCase()
      .trim();
    const userType = (user.type || user.userType || "")
      .toLowerCase()
      .trim();

    return (
      role === "nominee" ||
      userType === "nominee" ||
      email.includes("nominee")
    );
  } catch (error) {
    console.error("Error checking user role:", error);
    return false;
  }
};

// Redirect user based on login and role
function HomeRedirect() {
  const userString = localStorage.getItem("user");

  if (!userString) {
    return <Navigate to="/login" replace />;
  }

  return isNomineeUser() ? (
    <Navigate to="/nominee" replace />
  ) : (
    <Navigate to="/owner" replace />
  );
}

// Protect nominee routes
function ProtectedNomineeRoute({ children }) {
  const userString = localStorage.getItem("user");

  if (!userString) {
    return <Navigate to="/login" replace />;
  }

  if (isNomineeUser()) {
    return children;
  }

  return <Navigate to="/owner" replace />;
}

// Protect owner routes
function ProtectedOwnerRoute({ children }) {
  const userString = localStorage.getItem("user");

  if (!userString) {
    return <Navigate to="/login" replace />;
  }

  if (isNomineeUser()) {
    return <Navigate to="/nominee" replace />;
  }

  return children;
}

// Main App
export default function App() {
  return (
    <Routes>
      {/* Authentication Routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/" element={<HomeRedirect />} />

      {/* Owner Routes */}
      <Route
        path="/owner"
        element={
          <ProtectedOwnerRoute>
            <OwnerDashboard />
          </ProtectedOwnerRoute>
        }
      />

      <Route
        path="/owner/nominees"
        element={
          <ProtectedOwnerRoute>
            <OwnerNominees />
          </ProtectedOwnerRoute>
        }
      />

      <Route
        path="/owner/nominees/add"
        element={
          <ProtectedOwnerRoute>
            <AddNominee />
          </ProtectedOwnerRoute>
        }
      />

      <Route
        path="/owner/nominees/edit/:id"
        element={
          <ProtectedOwnerRoute>
            <EditNominee />
          </ProtectedOwnerRoute>
        }
      />

      <Route
        path="/owner/assets"
        element={
          <ProtectedOwnerRoute>
            <OwnerAssets />
          </ProtectedOwnerRoute>
        }
      />

      <Route
        path="/owner/assets/add"
        element={
          <ProtectedOwnerRoute>
            <AddAsset />
          </ProtectedOwnerRoute>
        }
      />

      <Route
        path="/owner/documents"
        element={
          <ProtectedOwnerRoute>
            <OwnerDocuments />
          </ProtectedOwnerRoute>
        }
      />

      {/* Face Enrollment Route */}
      <Route
        path="/face-enrollment"
        element={
          <ProtectedOwnerRoute>
            <FaceEnrollment />
          </ProtectedOwnerRoute>
        }
      />

      {/* Face Verification Route */}
      <Route
        path="/face-verification"
        element={
          <ProtectedOwnerRoute>
            <FaceVerification />
          </ProtectedOwnerRoute>
        }
      />

      {/* Heartbeat Route */}
      <Route
        path="/owner/heartbeat"
        element={
          <ProtectedOwnerRoute>
            <HeartbeatDashboard />
          </ProtectedOwnerRoute>
        }
      />

      <Route
        path="/owner/settings"
        element={
          <ProtectedOwnerRoute>
            <OwnerSettings />
          </ProtectedOwnerRoute>
        }
      />

      {/* Nominee Routes */}
      <Route
        path="/nominee"
        element={
          <ProtectedNomineeRoute>
            <NomineeDashboard />
          </ProtectedNomineeRoute>
        }
      />

      <Route
        path="/nominee/claims"
        element={
          <ProtectedNomineeRoute>
            <NomineeClaims />
          </ProtectedNomineeRoute>
        }
      />

      <Route
        path="/nominee/assets"
        element={
          <ProtectedNomineeRoute>
            <NomineeDashboard />
          </ProtectedNomineeRoute>
        }
      />

      <Route
        path="/nominee/about"
        element={
          <ProtectedNomineeRoute>
            <NomineeDashboard />
          </ProtectedNomineeRoute>
        }
      />

      {/* Unknown Routes */}
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
