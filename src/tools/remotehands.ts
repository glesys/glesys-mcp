import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type Glesys, READ, UPDATE, WRITE, run } from "../client.js";

export function registerRemoteHandsTools(server: McpServer, glesys: Glesys): void {
  server.registerTool(
    "remotehands_list",
    {
      description: "List remote hands requests on the project with status and instructions.",
      annotations: READ,
    },
    () => run(glesys.remoteHands.list()),
  );

  server.registerTool(
    "remotehands_details",
    {
      description: "Get details about a remote hands request, including its attachments.",
      inputSchema: {
        key: z.string().describe("Key of the remote hands request, from remotehands_list"),
      },
      annotations: READ,
    },
    (args) => run(glesys.remoteHands.details(args)),
  );

  server.registerTool(
    "remotehands_create",
    {
      description:
        "Request remote hands work on colocation services in a Glesys data center. "
        + "Costs money: billed per intervention, with a higher rate outside office hours. "
        + "Write instructions a technician can follow without follow-up questions.",
      inputSchema: {
        servicekeys: z
          .array(z.string())
          .describe(
            "Service keys the work applies to: co* keys from colocationrack_list, cs* keys "
            + "(physical servers) from server_list. All services must be in the same data center",
          ),
        title: z.string().max(100).optional().describe("Short summary of the work, max 100 characters"),
        instructions: z.string().describe("What the technician should do, precise and complete"),
        executionoption: z
          .enum(["asap", "scheduled"])
          .describe("asap performs the work as soon as possible"),
        trackingids: z
          .array(z.string())
          .optional()
          .describe("Tracking ids of inbound deliveries related to the work"),
        shipmentkeys: z
          .array(z.string())
          .optional()
          .describe("Keys of registered shipments related to the work, from shipment_list"),
      },
      annotations: WRITE,
    },
    (args) => run(glesys.remoteHands.create(args)),
  );

  server.registerTool(
    "remotehands_add_attachment",
    {
      description:
        "Add a file to a pending or in-progress remote hands request, up to 10 per request. "
        + "The response has an uploadurl: PUT the file to it with contenttype as its Content-Type "
        + "and a Content-Length of exactly sizeinbytes, before uploadurlexpiresat (15 minutes). The file is scanned for malware before it can be downloaded.",
      inputSchema: {
        key: z.string().describe("Key of the remote hands request, from remotehands_list"),
        filename: z
          .string()
          .min(1)
          .max(255)
          .describe("Name of the file, without slashes, backslashes, control characters or invisible formatting characters"),
        contenttype: z
          .enum([
            "image/png",
            "image/jpeg",
            "application/pdf",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          ])
          .describe("MIME type of the file: PNG, JPEG, PDF or XLSX"),
        sizeinbytes: z
          .number()
          .int()
          .min(1)
          .max(10485760)
          .describe("Exact size of the file in bytes, at most 10 MiB"),
      },
      annotations: WRITE,
    },
    (args) => run(glesys.remoteHands.addAttachment(args)),
  );

  server.registerTool(
    "remotehands_download_attachment",
    {
      description:
        "Get a short-lived URL to download an attachment on a remote hands request. Files still being scanned for malware, or that were blocked, can't be downloaded.",
      inputSchema: {
        attachmentid: z.string().describe("Attachment ID from remotehands_details or remotehands_add_attachment"),
      },
      annotations: READ,
    },
    (args) => run(glesys.remoteHands.downloadAttachment(args)),
  );

  server.registerTool(
    "remotehands_cancel",
    {
      description: "Cancel a remote hands request that has not been executed yet.",
      inputSchema: {
        key: z.string().describe("Key of the remote hands request to cancel"),
      },
      annotations: UPDATE,
    },
    (args) => run(glesys.remoteHands.cancel(args)),
  );
}
