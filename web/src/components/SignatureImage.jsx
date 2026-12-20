import { useEffect, useState } from 'react';
import { fetchImageUrl } from '../api.js';

// Shows an authorizer's signature picture. `version` changes make it reload after an upload.
export default function SignatureImage({ userId, version = 0, className = 'sig-img' }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true, made = null;
    fetchImageUrl(`/api/users/${userId}/signature`).then((u) => { made = u; if (live) setUrl(u); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [userId, version]);
  return url ? <img src={url} alt="" className={className} /> : null;
}
