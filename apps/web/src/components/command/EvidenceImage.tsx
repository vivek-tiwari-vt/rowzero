import Image from "next/image";
import { StatusDot } from "@/components/ui/StatusDot";
import type { Decision, ForensicBrief } from "@/lib/api/types";
import { assetUrl } from "@/lib/api/url";

/** The row's evidence image, unaltered on paper in a hairline frame, with its caption. */
export function EvidenceImage({ decision, brief }: { decision: Decision; brief: ForensicBrief | null }) {
  if (!decision.evidence_image) return null;
  return (
    <figure className="flex flex-col gap-2">
      <div className="rounded-md border bg-paper p-2">
        <Image
          src={assetUrl(decision.evidence_image)}
          alt={`Evidence image for ${decision.external_row_id}`}
          width={0}
          height={0}
          sizes="420px"
          unoptimized
          style={{ width: "100%", height: "auto" }}
        />
      </div>
      <figcaption className="text-dense text-secondary">{brief?.visual_evidence_note ?? <span className="font-mono">{decision.evidence_image}</span>}</figcaption>
      {brief?.evidence_image ? (
        <p className="flex items-center gap-2 text-dense text-muted">
          <StatusDot state="nebius" />
          <span>
            Sent to <span className="font-mono text-secondary">{brief.model}</span>
          </span>
        </p>
      ) : null}
    </figure>
  );
}
