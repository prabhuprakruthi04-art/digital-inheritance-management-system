import axios from "axios";
import FormData from "form-data";
import fs from "fs";
import path from "path";

/**
 * Uploads an encrypted file to IPFS via Pinata API
 * @param {string} filePath Absolute or relative path to the encrypted file on disk
 * @param {string} [customName] Optional display name for Pinata explorer/dashboard
 * @returns {Promise<string>} IPFS CID (IpfsHash)
 */
export const uploadToIPFS = async (filePath, customName = null) => {
  const pinataJwt = process.env.PINATA_JWT?.trim();

  if (!pinataJwt) {
    const errorMsg = "Pinata JWT is missing from environment variables (PINATA_JWT).";
    console.error("❌ [Pinata IPFS] Error:", errorMsg);
    throw new Error(errorMsg);
  }

  if (!fs.existsSync(filePath)) {
    const errorMsg = `File not found on disk for IPFS upload: ${filePath}`;
    console.error("❌ [Pinata IPFS] Error:", errorMsg);
    throw new Error(errorMsg);
  }

  const fileStats = fs.statSync(filePath);
  const displayName = customName || path.basename(filePath);

  console.log(`\n================= PINATA IPFS UPLOAD =================`);
  console.log(`📦 File: ${displayName}`);
  console.log(`📊 Size: ${fileStats.size} bytes (${(fileStats.size / 1024).toFixed(2)} KB)`);
  console.log(`🔑 Pinata JWT Auth: Configured (${pinataJwt.substring(0, 15)}...)`);
  console.log(`🚀 Uploading to https://api.pinata.cloud/pinning/pinFileToIPFS...`);

  try {
    const data = new FormData();
    data.append("file", fs.createReadStream(filePath));

    // Pinata metadata for organization in Pinata dashboard
    const metadata = JSON.stringify({
      name: displayName,
      keyvalues: {
        system: "DIMS",
        encrypted: "true",
        cipher: "AES-256-GCM",
        uploadedAt: new Date().toISOString(),
      },
    });
    data.append("pinataMetadata", metadata);

    // Pinata pinning options (CIDv1 or CIDv0)
    const pinataOptions = JSON.stringify({
      cidVersion: 0,
    });
    data.append("pinataOptions", pinataOptions);

    const res = await axios.post(
      "https://api.pinata.cloud/pinning/pinFileToIPFS",
      data,
      {
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        headers: {
          ...data.getHeaders(),
          Authorization: `Bearer ${pinataJwt}`,
        },
      }
    );

    const ipfsHash = res.data?.IpfsHash;

    if (!ipfsHash) {
      throw new Error("Pinata response did not contain an IpfsHash.");
    }

    console.log(`✅ [Pinata IPFS] File pinned successfully!`);
    console.log(`🌐 IPFS CID: ${ipfsHash}`);
    console.log(`🔗 Gateway URL: https://gateway.pinata.cloud/ipfs/${ipfsHash}`);
    console.log(`======================================================\n`);

    return ipfsHash;
  } catch (error) {
    const errorDetails = error.response?.data || error.message;
    console.error("❌ [Pinata IPFS Upload Error]:", errorDetails);
    throw new Error(
      typeof errorDetails === "object"
        ? JSON.stringify(errorDetails)
        : errorDetails
    );
  }
};
