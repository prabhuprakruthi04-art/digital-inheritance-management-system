import multer from "multer";
import path from "path";
import fs from "fs";

// Allowed MIME type prefixes (includes application/octet-stream for encrypted payloads)
const allowedPrefixes = [
  "image/",
  "video/",
  "audio/",
  "application/",
  "text/",
];

const fileFilter = (req, file, cb) => {
  const isAllowed = allowedPrefixes.some((prefix) =>
    file.mimetype.startsWith(prefix)
  );

  if (!isAllowed) {
    return cb(
      new Error("Invalid file type. Allowed: Images, Videos, PDFs, Encrypted Blobs, Audio, and Text files."),
      false
    );
  }

  const fileSize = parseInt(req.headers["content-length"] || "0", 10);
  const isVideo = file.mimetype.startsWith("video/");

  const maxVideoSize = 2 * 1024 * 1024 * 1024; // 2 GB
  const maxOtherSize = 100 * 1024 * 1024;       // 100 MB

  if (isVideo && fileSize > maxVideoSize) {
    return cb(new Error("Video file size exceeds the 2 GB limit."), false);
  }

  if (!isVideo && fileSize > maxOtherSize) {
    return cb(new Error("File size exceeds the 100 MB limit."), false);
  }

  cb(null, true);
};

const getUploadTempDir = () => {
  const tempDir = process.cwd().endsWith("backend")
    ? path.join(process.cwd(), "uploads", "temp")
    : path.join(process.cwd(), "backend", "uploads", "temp");
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }
  return tempDir;
};

export const upload = multer({
  dest: getUploadTempDir(),
  limits: {
    fileSize: 2 * 1024 * 1024 * 1024, // Outer cap set to 2 GB
  },
  fileFilter,
});

export default upload;
