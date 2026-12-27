import { MemeDocumentSchema } from "@meme/shared";

export interface RenderJobMessage {
  jobId: string;
  document: unknown;
  format: "png" | "jpeg" | "webp";
}

export default {
  async queue(batch: MessageBatch<RenderJobMessage>): Promise<void> {
    for (const message of batch.messages) {
      const parsed = MemeDocumentSchema.safeParse(message.body.document);
      if (!parsed.success) {
        console.error(JSON.stringify({ event: "render_job_invalid", jobId: message.body.jobId }));
        message.ack();
        continue;
      }
      console.log(
        JSON.stringify({
          event: "render_job_received_stub",
          jobId: message.body.jobId,
          templateId: parsed.data.templateId,
          format: message.body.format,
        })
      );
      message.ack();
    }
  },
};
