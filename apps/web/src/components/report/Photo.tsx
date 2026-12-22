"use client";

import Image from "next/image";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { assetUrl } from "@/lib/api/url";
import type { Noun } from "@/lib/labels";
import { capital } from "@/lib/labels/text";
import { photoWords } from "@/lib/report/words";

/** The picture that came with the order, unaltered. Pressing it shows it at full size. */
export function Photo({ path, noun }: { path: string; noun: Noun }) {
  const [full, setFull] = useState(false);
  const what = photoWords(path);
  // Every sample picture is 640 by 360, which holds its place while it loads.
  const picture = (className: string) => <Image src={assetUrl(path)} alt={`${capital(what)}.`} width={640} height={360} unoptimized className={className} />;
  return (
    <figure className="flex flex-col gap-2">
      <button type="button" onClick={() => setFull(true)} title="Show full size" className="w-full max-w-modal rounded-md border bg-paper p-2">
        {picture("h-auto w-full")}
      </button>
      <figcaption className="text-dense text-secondary">Came with this {noun.one}: {what}.</figcaption>
      <Modal open={full} onClose={() => setFull(false)} title="The picture" isWide>
        {full ? <div className="flex justify-center rounded-md bg-paper p-2">{picture("h-auto max-w-full")}</div> : null}
      </Modal>
    </figure>
  );
}
