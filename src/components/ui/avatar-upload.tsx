/**
 * AvatarUpload — Profile photo upload to the signed-in user's private folder.
 * Avatar objects are public-read in the existing bucket; writes are restricted by Storage RLS.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AvatarCropModal } from "@/components/ui/avatar-crop-modal";

interface Props {
  src: string;
  name: string;
  size?: number;
  onChanged?: (url: string) => void;
  editable?: boolean;
}

export function AvatarUpload({ src, name, size = 64, onChanged, editable = true }: Props) {
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingCrop, setPendingCrop] = useState<{ url: string; fileName: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (pendingCrop?.url) URL.revokeObjectURL(pendingCrop.url);
    };
  }, [pendingCrop]);

  const initials = name
    .split(" ")
    .map((word) => word[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setErrorMessage(null);
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    ) {
      setErrorMessage("Choose a JPG, PNG, or WebP image under 10 MB.");
      return;
    }

    if (pendingCrop?.url) URL.revokeObjectURL(pendingCrop.url);
    const objectUrl = URL.createObjectURL(file);
    setPendingCrop({ url: objectUrl, fileName: file.name });
  };

  const cancelCrop = () => {
    if (pendingCrop?.url) URL.revokeObjectURL(pendingCrop.url);
    setPendingCrop(null);
  };

  const uploadCroppedFile = async (file: File) => {
    if (pendingCrop?.url) URL.revokeObjectURL(pendingCrop.url);
    setPendingCrop(null);

    setErrorMessage(null);
    if (file.size > 2 * 1024 * 1024) {
      setErrorMessage("Cropped image exceeds 2 MB. Try zooming in or choosing another photo.");
      return;
    }

    setLoading(true);
    let uploadedPath: string | null = null;
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Sign in again before changing your photo.");

      const extension =
        file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
      uploadedPath = authData.user.id + "/" + crypto.randomUUID() + "." + extension;
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(uploadedPath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type,
        });
      if (uploadError) throw new Error("Photo upload failed. Please retry.");

      const publicUrl = supabase.storage.from("avatars").getPublicUrl(uploadedPath).data.publicUrl;
      const { error: profileError } = await supabase
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("id", authData.user.id);
      if (profileError) {
        await supabase.storage.from("avatars").remove([uploadedPath]);
        throw new Error("Photo uploaded but could not be saved to your profile.");
      }

      setPreview(publicUrl);
      onChanged?.(publicUrl);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error ? error.message : "Photo upload failed. Please retry.",
      );
    } finally {
      setLoading(false);
    }
  };

  const displaySrc = preview || src || undefined;
  const badgeSize = Math.min(26, Math.max(20, Math.round(size * 0.28)));

  return (
    <div
      style={{ position: "relative", width: size, height: size, flexShrink: 0 }}
      title={editable ? "Change profile photo" : name}
    >
      <div
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          background: displaySrc
            ? "transparent"
            : "linear-gradient(135deg, var(--theme-color-500), var(--theme-color-900))",
          border: "2.5px solid var(--theme-glow)",
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: editable ? "pointer" : "default",
          boxShadow: "0 2px 12px rgba(124,58,237,0.25)",
        }}
        onClick={() => editable && inputRef.current?.click()}
      >
        {loading ? (
          <Loader2
            size={size * 0.35}
            color="#FFF"
            style={{ animation: "spin 1s linear infinite" }}
          />
        ) : displaySrc ? (
          <img
            src={displaySrc}
            alt={name}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        ) : (
          <span
            style={{
              color: "#FFF",
              fontSize: size * 0.3,
              fontWeight: 800,
              letterSpacing: "-0.02em",
            }}
          >
            {initials}
          </span>
        )}
      </div>
      {editable && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Change photo"
          style={{
            position: "absolute",
            bottom: 0,
            right: 0,
            width: badgeSize,
            height: badgeSize,
            borderRadius: "50%",
            background: "linear-gradient(135deg, var(--theme-color-500), var(--theme-color-900))",
            border: "2px solid #FFFFFF",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
          }}
        >
          <Camera size={Math.round(badgeSize * 0.52)} color="#FFF" />
        </button>
      )}
      {errorMessage && (
        <span
          role="alert"
          style={{
            position: "absolute",
            top: size + 3,
            left: 0,
            width: 190,
            color: "#9F2D16",
            fontSize: 11,
          }}
        >
          {errorMessage}
        </span>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: "none" }}
        onChange={handleFile}
      />
      {pendingCrop && (
        <AvatarCropModal
          imageSrc={pendingCrop.url}
          fileName={pendingCrop.fileName}
          onCancel={cancelCrop}
          onConfirm={(croppedFile) => void uploadCroppedFile(croppedFile)}
        />
      )}
    </div>
  );
}
