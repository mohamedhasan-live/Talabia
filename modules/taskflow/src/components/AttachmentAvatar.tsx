import { useEffect, useState } from 'react';
import { useAuth } from '@/app/auth';
import { Avatar } from '@/components/ui';
import { attachmentUrl } from '@/services/attachment-service';

export function AttachmentAvatar({
  name,
  attachmentId,
  file = null,
}: {
  name: string;
  attachmentId: string | null | undefined;
  file?: File | null;
}) {
  const { gateway } = useAuth();
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') {
      setFileUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!attachmentId || file) {
      setSavedUrl(null);
      return;
    }
    let active = true;
    void attachmentUrl(gateway, attachmentId, 900)
      .then((url) => {
        if (active) setSavedUrl(url);
      })
      .catch(() => {
        if (active) setSavedUrl(null);
      });
    return () => {
      active = false;
    };
  }, [gateway, attachmentId, file]);

  return <Avatar name={name} src={fileUrl ?? savedUrl} large />;
}
