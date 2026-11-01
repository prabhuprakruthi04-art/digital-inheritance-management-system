import axios from "axios";
import FormData from "form-data";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import dotenv from "dotenv";

dotenv.config();
if (!process.env.PINATA_JWT) {
  dotenv.config({ path: "./backend/.env", override: true });
}

async function testHttpEndpoint() {
  console.log("=================================================");
  console.log("TESTING HTTP POST /api/documents/upload ENDPOINT");
  console.log("=================================================");

  // 1. Prepare sample PDF
  const pdfBytes = Buffer.from("%PDF-1.4\n% DIMS Test Document\n1 0 obj << /Title (Test Document) >> endobj\ntrailer << /Root 1 0 R >> %%EOF");
  const originalFileName = `http_test_${Date.now()}.pdf`;

  // 2. Encrypt using AES-256-GCM
  const keyBuffer = crypto.randomBytes(32);
  const ivBuffer = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, ivBuffer);
  const ciphertext = Buffer.concat([cipher.update(pdfBytes), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const sha256Hash = "0x" + crypto.createHash("sha256").update(ciphertext).digest("hex");

  const tempFile = path.join(process.cwd(), "backend", "uploads", `temp-upload-${Date.now()}.bin`);
  fs.writeFileSync(tempFile, ciphertext);

  const form = new FormData();
  form.append("file", fs.createReadStream(tempFile), {
    filename: `encrypted-${originalFileName}`,
    contentType: "application/octet-stream",
  });
  form.append("title", "HTTP Ingested PDF Will");
  form.append("name", "HTTP Ingested PDF Will");
  form.append("category", "Legal");
  form.append("nominee", "Rahul Sharma");
  form.append("nomineeEmail", "rahul.nominee.dims@gmail.com");
  form.append("isClientEncrypted", "true");
  form.append("originalFileName", originalFileName);
  form.append("originalMimeType", "application/pdf");
  form.append("originalFileSize", pdfBytes.length.toString());
  form.append(
    "encryptionMeta",
    JSON.stringify({
      algorithm: "aes-256-gcm",
      key: keyBuffer.toString("hex"),
      iv: ivBuffer.toString("hex"),
      authTag: authTag.toString("hex"),
      sha256Hash,
    })
  );

  try {
    const res = await axios.post("http://localhost:5000/api/documents/upload", form, {
      headers: {
        ...form.getHeaders(),
      },
      timeout: 30000,
    });

    console.log("✅ HTTP Upload Succeeded! Status:", res.status);
    console.log("Response Body:", {
      success: res.data?.success,
      ipfsCid: res.data?.ipfsCid,
      docId: res.data?.data?._id,
      status: res.data?.data?.status,
    });

    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    return res.data;
  } catch (err) {
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    console.error("❌ HTTP Upload Failed:", err.response?.data || err.message);
    throw err;
  }
}

testHttpEndpoint().catch(() => process.exit(1));
