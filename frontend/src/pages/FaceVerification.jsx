
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Camera,
  CheckCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import * as faceapi from "@vladmandic/face-api";

import FaceCamera from "../components/face/FaceCamera";
import API from "../services/api";

const MODEL_URL =
  "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/model";

export default function FaceVerification() {
  const navigate = useNavigate();

  const [cameraStarted, setCameraStarted] = useState(false);
  const [capturedImage, setCapturedImage] = useState(null);
  const [loading, setLoading] = useState(false);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [error, setError] = useState("");

  // Get logged-in owner's MongoDB ID
  const getOwnerId = () => {
    try {
      const user = JSON.parse(localStorage.getItem("user") || "{}");
      return user._id || user.id || null;
    } catch {
      return null;
    }
  };

  // Load face recognition models
  useEffect(() => {
    let isMounted = true;

    const loadModels = async () => {
      try {
        await faceapi.tf.setBackend("cpu");
        await faceapi.tf.ready();

        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
          faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);

        if (isMounted) {
          setModelsLoaded(true);
          setError("");
        }
      } catch (err) {
        console.error("Face model loading error:", err);

        if (isMounted) {
          setError(
            "Unable to load face recognition models. Please check your internet connection and refresh."
          );
        }
      }
    };

    loadModels();

    return () => {
      isMounted = false;
    };
  }, []);

  // Extract 128-number face descriptor
  const extractFaceDescriptor = async (imageSrc) => {
    const image = document.createElement("img");
    image.src = imageSrc;

    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () =>
        reject(new Error("Could not process the captured image."));
    });

    const result = await faceapi
      .detectSingleFace(
        image,
        new faceapi.TinyFaceDetectorOptions({
          inputSize: 320,
          scoreThreshold: 0.5,
        })
      )
      .withFaceLandmarks()
      .withFaceDescriptor();

    if (!result) {
      throw new Error(
        "No face detected. Please capture your face clearly."
      );
    }

    return Array.from(result.descriptor);
  };

  // Receive captured image
  const handleCapture = (image) => {
    setCapturedImage(image);
    setCameraStarted(false);
    setError("");
  };

  // Verify face with backend
  const handleVerify = async () => {
    if (loading) return;

    const ownerId = getOwnerId();

    if (!ownerId) {
      setError("Your login session is missing. Please log in again.");
      return;
    }

    if (!capturedImage) {
      setError("Please capture your face first.");
      return;
    }

    if (!modelsLoaded) {
      setError("Face recognition models are still loading.");
      return;
    }

    try {
      setLoading(true);
      setError("");

      // Extract face descriptor
      const faceDescriptor =
        await extractFaceDescriptor(capturedImage);

      // Send only descriptor and owner ID to backend
      const response = await API.post(
        "/biometrics/verify-face",
        {
          ownerId,
          faceDescriptor,
        }
      );

      // Check backend response
      if (!response.data?.success) {
        throw new Error(
          response.data?.message || "Face verification failed."
        );
      }

      toast.success("Face verified successfully!");

      // Navigate only after successful backend verification
      navigate("/owner/heartbeat", { replace: true });

    } catch (err) {
      console.error("Face verification error:", err);

      const message =
        err.response?.data?.message ||
        err.message ||
        "Face verification failed. Please try again.";

      setError(message);
      toast.error(message);

    } finally {
      setLoading(false);
    }
  };

  // Retake captured image
  const handleRetake = () => {
    if (loading) return;

    setCapturedImage(null);
    setError("");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-100 px-4 py-8">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-8 shadow-xl">

        {/* Page Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-indigo-100">
            <ShieldCheck size={34} className="text-indigo-600" />
          </div>

          <h1 className="text-3xl font-bold text-gray-900">
            Face Verification
          </h1>

          <p className="mt-2 text-gray-500">
            Verify your identity using your registered facial
            biometrics to confirm your activity.
          </p>
        </div>

        {/* Error Message */}
        {error && (
          <div className="mb-6 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
            <X size={20} className="mt-0.5 shrink-0" />
            <p className="text-sm">{error}</p>
          </div>
        )}

        {/* Camera Ready */}
        {!cameraStarted && !capturedImage && (
          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-10 text-center">
            <Camera size={48} className="mx-auto mb-4 text-gray-400" />

            <h2 className="text-xl font-semibold text-gray-900">
              Camera Feed Ready
            </h2>

            <p className="mx-auto mt-2 max-w-md text-sm text-gray-500">
              Position your face clearly in front of the camera
              and click below to start verification.
            </p>

            <button
              type="button"
              onClick={() => {
                setError("");
                setCameraStarted(true);
              }}
              disabled={!modelsLoaded || loading}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-3 font-semibold text-white shadow hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
            >
              <Camera size={19} />

              {modelsLoaded
                ? "Start Face Scan"
                : "Loading AI Models..."}
            </button>
          </div>
        )}

        {/* Webcam */}
        {cameraStarted && !capturedImage && (
          <div>
            <FaceCamera onCapture={handleCapture} />

            <button
              type="button"
              onClick={() => {
                setCameraStarted(false);
                setError("");
              }}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-5 py-3 font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              <X size={18} />
              Cancel Scan
            </button>
          </div>
        )}

        {/* Captured Image Preview */}
        {capturedImage && (
          <div className="flex flex-col items-center">
            <p className="mb-4 font-medium text-gray-700">
              Captured Face Preview
            </p>

            <img
              src={capturedImage}
              alt="Captured face for verification"
              className="w-80 rounded-lg border shadow"
            />

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">

              {/* Retake Button */}
              <button
                type="button"
                onClick={handleRetake}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-gray-600 px-5 py-3 font-medium text-white hover:bg-gray-700 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={18} />
                Retake
              </button>

              {/* Verify Button */}
              <button
                type="button"
                onClick={handleVerify}
                disabled={loading || !modelsLoaded}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 px-5 py-3 font-medium text-white hover:bg-green-700 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle size={18} />

                {loading
                  ? "Verifying Face..."
                  : "Verify Identity"}
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
