import { uploadAttachment, deleteAttachment } from "@cofounderai/core/attachments/mutations";
import { checkAttachmentFile, JOB_FILE_RULE } from "@cofounderai/core/attachments/rules";
import { requireModule } from "@cofounderai/core/licensing/queries";

const JOB_ENTITY_TYPE = "job";

/** ARK-09: the size and type are checked here whatever the form did. */
export async function uploadJobAttachment(businessId: string, jobId: string, file: File): Promise<void> {
  await requireModule(businessId, "fsm");
  const check = checkAttachmentFile(file, JOB_FILE_RULE);
  if (!check.ok) throw new Error(check.reason);
  await uploadAttachment({
    businessId,
    entityType: JOB_ENTITY_TYPE,
    entityId: jobId,
    file: new Blob([file], { type: check.contentType }),
    fileName: file.name,
  });
}

export { deleteAttachment as deleteJobAttachment };
