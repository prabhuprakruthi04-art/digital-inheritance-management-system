import axios from "axios";

async function checkApi() {
  const assetsRes = await axios.get("http://localhost:5000/api/assets");
  console.log("Assets count from /api/assets:", assetsRes.data?.length);
  console.log("Full items:", JSON.stringify(assetsRes.data, null, 2));

  const docRes = await axios.get("http://localhost:5000/api/documents");
  console.log("\nDocs count from /api/documents:", docRes.data?.data?.length);
  console.log("Docs items:", JSON.stringify(docRes.data?.data?.map(d => ({
    id: d._id,
    name: d.name,
    cid: d.ipfsCid,
    gateway: d.ipfsGatewayUrl,
    status: d.status,
  })), null, 2));
}

checkApi().catch(e => console.error("API check error:", e.message));
