"use client";

import { ImagePlus, Loader2, Trash2, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent } from "react";

import { useViewer } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { hueFromId } from "@/lib/profiles/profile";
import { AVATAR_ACCEPT, AvatarImageError, prepareAvatarBlob } from "@/lib/profiles/image-client";
import type { Profile } from "@/types/profile";
import type { ActionResult } from "@/types/result";

const ENDPOINT = "/api/v1/profiles/me/avatar";

type Stage =
  | { name: "idle" }
  | { name: "preparing" }
  | { name: "preview"; blob: Blob; previewUrl: string }
  | { name: "uploading"; previewUrl: string; percent: number }
  | { name: "removing" };

/** Sends the picture with XMLHttpRequest, because fetch cannot report upload progress. */
function upload(blob: Blob, onProgress: (percent: number) => void): Promise<ActionResult<{ profile: Profile }>> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", ENDPOINT);
    request.responseType = "json";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      const body = request.response as ActionResult<{ profile: Profile }> | null;
      if (body && typeof body === "object" && "ok" in body) resolve(body);
      else reject(new Error("bad response"));
    };
    request.onerror = () => reject(new Error("network"));
    const form = new FormData();
    form.append("file", blob, blob.type === "image/webp" ? "avatar.webp" : "avatar.jpg");
    request.send(form);
  });
}

/**
 * Change or remove the profile picture. The chosen photo is cropped square and
 * shrunk in the browser, shown as a preview, and only uploaded when you press
 * "Save picture". A picture is saved straight away (it does not wait for the
 * rest of the profile form).
 */
export function AvatarUploader() {
  const { viewer, updateProfile } = useViewer();
  const { profile } = viewer;
  const router = useRouter();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>({ name: "idle" });
  const [error, setError] = useState<string | null>(null);

  // Free the temporary preview address when it is no longer needed.
  const previewUrl = "previewUrl" in stage ? stage.previewUrl : null;
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function onFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // lets the same file be chosen again later
    if (!file) return;
    setError(null);
    setStage({ name: "preparing" });
    try {
      const blob = await prepareAvatarBlob(file);
      setStage({ name: "preview", blob, previewUrl: URL.createObjectURL(blob) });
    } catch (caught) {
      setStage({ name: "idle" });
      setError(caught instanceof AvatarImageError ? caught.message : "That picture could not be used.");
    }
  }

  async function save() {
    if (stage.name !== "preview") return;
    const { blob, previewUrl: url } = stage;
    setError(null);
    setStage({ name: "uploading", previewUrl: url, percent: 0 });
    try {
      const result = await upload(blob, (percent) => setStage({ name: "uploading", previewUrl: url, percent }));
      if (!result.ok) {
        setError(result.error.message);
        setStage({ name: "preview", blob, previewUrl: url });
        return;
      }
      updateProfile(result.data.profile);
      router.refresh();
      toast({ title: "Picture saved", description: "Your new picture shows everywhere.", tone: "success" });
      setStage({ name: "idle" });
    } catch {
      setError("The upload did not finish. Check your connection and try again.");
      setStage({ name: "preview", blob, previewUrl: url });
    }
  }

  async function remove() {
    setError(null);
    setStage({ name: "removing" });
    try {
      const response = await fetch(ENDPOINT, { method: "DELETE" });
      const result = (await response.json()) as ActionResult<{ profile: Profile }>;
      if (!result.ok) {
        setError(result.error.message);
      } else {
        updateProfile(result.data.profile);
        router.refresh();
        toast({ title: "Picture removed", tone: "info" });
      }
    } catch {
      setError("The picture could not be removed. Check your connection and try again.");
    }
    setStage({ name: "idle" });
  }

  const busy = stage.name === "preparing" || stage.name === "uploading" || stage.name === "removing";
  const shownSrc = previewUrl ?? profile.avatarUrl;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <Avatar
          name={profile.displayName}
          hue={hueFromId(profile.id)}
          src={shownSrc}
          size="xl"
          label={`Your picture${previewUrl ? " (preview, not saved yet)" : ""}`}
        />
        <div className="min-w-0 space-y-2">
          <input
            ref={inputRef}
            type="file"
            accept={AVATAR_ACCEPT}
            onChange={onFileChosen}
            className="sr-only"
            aria-label="Choose a profile picture"
            tabIndex={-1}
          />
          {stage.name === "preview" || stage.name === "uploading" ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={save} disabled={stage.name === "uploading"}>
                {stage.name === "uploading" ? (
                  <>
                    <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Uploading {stage.percent}%
                  </>
                ) : (
                  <>
                    <Upload className="size-4" aria-hidden="true" /> Save picture
                  </>
                )}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={stage.name === "uploading"}
                onClick={() => setStage({ name: "idle" })}
              >
                <X className="size-4" aria-hidden="true" /> Cancel
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => inputRef.current?.click()}>
                {stage.name === "preparing" ? (
                  <>
                    <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Preparing…
                  </>
                ) : (
                  <>
                    <ImagePlus className="size-4" aria-hidden="true" />{" "}
                    {profile.avatarUrl ? "Replace picture" : "Upload picture"}
                  </>
                )}
              </Button>
              {profile.avatarUrl ? (
                <Button size="sm" variant="ghost" disabled={busy} onClick={remove}>
                  {stage.name === "removing" ? (
                    <>
                      <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Removing…
                    </>
                  ) : (
                    <>
                      <Trash2 className="size-4" aria-hidden="true" /> Remove
                    </>
                  )}
                </Button>
              ) : null}
            </div>
          )}
          <p className="text-xs leading-5 text-ink-faint">
            JPEG, PNG or WebP. Cropped to a square and saved at 512 px; the upload is at most 2 MB.
          </p>
        </div>
      </div>

      {stage.name === "uploading" ? (
        <div
          role="progressbar"
          aria-label="Upload progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={stage.percent}
          className="h-1.5 overflow-hidden rounded-full bg-ink/10"
        >
          <div className="h-full rounded-full bg-[image:var(--btn-bg)] transition-[width]" style={{ width: `${stage.percent}%` }} />
        </div>
      ) : null}
      {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
    </div>
  );
}
