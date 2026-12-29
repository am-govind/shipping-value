import { forwardRef, useEffect, useState, type ImgHTMLAttributes } from "react";

import { api } from "../lib/api";

export const AuthenticatedImage = forwardRef<HTMLImageElement, Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string }>(
  function AuthenticatedImage({ src, ...props }, ref) {
    const [blobUrl, setBlobUrl] = useState<string>();

    useEffect(() => {
      let cancelled = false;
      let createdUrl: string | undefined;
      setBlobUrl(undefined);
      void (async () => {
        try {
          const blob = await api.http.fetchBlob(src);
          createdUrl = URL.createObjectURL(blob);
          if (cancelled) URL.revokeObjectURL(createdUrl);
          else setBlobUrl(createdUrl);
        } catch {
          // Leave image unloaded on auth/fetch error
        }
      })();
      return () => {
        cancelled = true;
        if (createdUrl) URL.revokeObjectURL(createdUrl);
      };
    }, [src]);

    return <img ref={ref} src={blobUrl} {...props} />;
  },
);
