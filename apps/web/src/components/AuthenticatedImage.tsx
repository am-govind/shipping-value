import { forwardRef, useEffect, useState, type ImgHTMLAttributes } from "react";

import { getAccessToken } from "../lib/api";

export const AuthenticatedImage = forwardRef<HTMLImageElement, Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string }>(
  function AuthenticatedImage({ src, ...props }, ref) {
    const [blobUrl, setBlobUrl] = useState<string>();

    useEffect(() => {
      let cancelled = false;
      let createdUrl: string | undefined;
      setBlobUrl(undefined);
      void (async () => {
        const token = await getAccessToken();
        if (!token) return;
        const response = await fetch(src, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) return;
        createdUrl = URL.createObjectURL(await response.blob());
        if (cancelled) URL.revokeObjectURL(createdUrl);
        else setBlobUrl(createdUrl);
      })();
      return () => {
        cancelled = true;
        if (createdUrl) URL.revokeObjectURL(createdUrl);
      };
    }, [src]);

    return <img ref={ref} src={blobUrl} {...props} />;
  },
);
