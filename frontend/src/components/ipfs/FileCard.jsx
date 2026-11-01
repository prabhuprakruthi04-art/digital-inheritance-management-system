import { useState } from "react";
import DocumentPreview from "./DocumentPreview";

export default function FileCard({ document, onDelete }) {
  const [showPreview, setShowPreview] = useState(false);

  const ipfsUrl =
    document.url ||
    document.ipfsGatewayUrl ||
    (document.ipfsCid ? `https://gateway.pinata.cloud/ipfs/${document.ipfsCid}` : null) ||
    (document.cid ? `https://gateway.pinata.cloud/ipfs/${document.cid}` : null);

  const cid = document.ipfsCid || document.cid;

  return (
    <>
      <div className="bg-white border rounded-xl p-5 shadow-sm hover:shadow-md transition">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-semibold truncate text-gray-900">
              {document.name || document.title || document.originalFileName || "Encrypted Document"}
            </h3>

            <p className="text-sm text-gray-500 mt-1">
              {document.mimeType || "application/pdf"}
            </p>

            {cid && (
              <p className="text-xs font-mono text-indigo-600 truncate mt-1.5 bg-indigo-50 px-2 py-0.5 rounded">
                CID: {cid}
              </p>
            )}

            {document.createdAt && (
              <p className="text-xs text-gray-400 mt-2">
                Uploaded {new Date(document.createdAt).toLocaleDateString()}
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-3 mt-5">
          <button
            onClick={() => setShowPreview(true)}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 text-sm font-medium cursor-pointer"
          >
            Preview
          </button>

          {ipfsUrl && (
            <a
              href={ipfsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-lg border hover:bg-gray-50 text-sm font-medium text-gray-700 flex items-center gap-1"
            >
              Pinata IPFS ↗
            </a>
          )}

          {onDelete && (
            <button
              onClick={() => onDelete(document._id || document.id)}
              className="px-4 py-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 text-sm font-medium cursor-pointer"
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {showPreview && (
        <DocumentPreview
          document={{ ...document, url: ipfsUrl }}
          onClose={() => setShowPreview(false)}
        />
      )}
    </>
  );
}
