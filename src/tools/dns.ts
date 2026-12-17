import { domainToASCII } from "node:url";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DESTRUCTIVE, type Glesys, READ, run, UPDATE, WRITE, yesno } from "../client.js";

// The API only accepts lowercase ASCII domain names, so normalize before sending.
function punycode(domainname: string): string {
  return domainToASCII(domainname.toLowerCase()) || domainname.toLowerCase();
}

function trailingDot(value: string | undefined): string | undefined {
  return value === undefined || value.endsWith(".") ? value : `${value}.`;
}

// punycode() would cut input at these, turning example.com/x into example.com.
const domainnameSchema = z
  .string()
  .regex(/^[^/?#@\\]+$/, "Domain name only, without a path or URL")
  .describe("Domain name, e.g. example.com");

const recordTypeSchema = z
  .enum(["A", "AAAA", "ALIAS", "CAA", "CNAME", "MX", "NS", "PTR", "SRV", "TXT", "URL", "SOA", "SSHFP"])
  .describe("Record type (uppercase)");

const ttlSchema = z
  .number()
  .int()
  .min(60)
  .max(31556926)
  .describe("TTL in seconds (default 3600)");

export function registerDnsTools(server: McpServer, glesys: Glesys): void {
  server.registerTool(
    "dns_list_domains",
    {
      description: "List all DNS zones (domains) on the project.",
      annotations: READ,
    },
    () => run(glesys.domain.list()),
  );

  server.registerTool(
    "dns_domain_details",
    {
      description:
        "Get details about a DNS zone, including SOA settings, DNSSEC status and records, and registrar information (whether the domain is registered through Glesys).",
      inputSchema: { domainname: domainnameSchema },
      annotations: READ,
    },
    ({ domainname }) => run(glesys.domain.details({ domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_add_domain",
    {
      description:
        "Add an existing domain as a DNS zone on Glesys nameservers. This does not register the domain — use dns_register_domain to purchase one. By default a set of standard records is created. Common freemail domain names are rejected.",
      inputSchema: {
        domainname: domainnameSchema,
        createrecords: z
          .boolean()
          .optional()
          .describe("Create standard records (A, MX, ...) pointing at Glesys. Default true."),
      },
      annotations: WRITE,
    },
    ({ domainname, createrecords }) =>
      run(
        glesys.domain.add({
          domainname: punycode(domainname),
          createrecords: yesno(createrecords),
        }),
      ),
  );

  server.registerTool(
    "dns_edit_domain",
    {
      description:
        "Edit a DNS zone's SOA settings. Omitted fields keep their current values. This is the only way to change the zone's default TTL.",
      inputSchema: {
        domainname: domainnameSchema,
        ttl: ttlSchema.optional().describe("Default TTL for the zone in seconds"),
        refresh: z.number().int().min(300).max(31556926).optional(),
        retry: z.number().int().min(300).max(31556926).optional(),
        expire: z.number().int().min(300).max(31556926).optional(),
        minimum: z.number().int().min(300).max(31556926).optional(),
        primarynameserver: z.string().optional().describe("Primary nameserver hostname"),
        responsibleperson: z
          .string()
          .optional()
          .describe("SOA contact, e.g. hostmaster.example.com"),
      },
      annotations: UPDATE,
    },
    ({ domainname, primarynameserver, responsibleperson, ...args }) =>
      run(
        glesys.domain.edit({
          ...args,
          domainname: punycode(domainname),
          primarynameserver: trailingDot(primarynameserver),
          responsibleperson: trailingDot(responsibleperson),
        }),
      ),
  );

  server.registerTool(
    "dns_export_zone",
    {
      description: "Export a DNS zone as a standard zone file.",
      inputSchema: { domainname: domainnameSchema },
      annotations: READ,
    },
    ({ domainname }) => run(glesys.domain.export({ domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_delete_domain",
    {
      description:
        "Remove a DNS zone and all its records from Glesys nameservers. Irreversible. Fails if the domain has email accounts (pass forcedeleteemail to delete those too) or an active Glesys registration.",
      inputSchema: {
        domainname: domainnameSchema,
        forcedeleteemail: z
          .boolean()
          .optional()
          .describe("Also delete all email accounts and aliases on the domain"),
      },
      annotations: DESTRUCTIVE,
    },
    ({ domainname, forcedeleteemail }) =>
      run(
        glesys.domain.delete({
          domainname: punycode(domainname),
          forcedeleteemail:
            yesno(forcedeleteemail),
        }),
      ),
  );

  server.registerTool(
    "dns_list_records",
    {
      description:
        "List all records in a DNS zone with their record IDs. Record IDs are needed to update or delete records.",
      inputSchema: { domainname: domainnameSchema },
      annotations: READ,
    },
    ({ domainname }) => run(glesys.domain.listRecords({ domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_add_record",
    {
      description:
        "Add a record to a DNS zone. SSHFP data is \"<algorithm> 2 <fingerprint>\": algorithm 1 (RSA), 3 (ECDSA), 4 (Ed25519) or 6 (Ed448), and the 64-character hex SHA-256 fingerprint.",
      inputSchema: {
        domainname: domainnameSchema,
        host: z
          .string()
          .max(70)
          .describe("Host, e.g. \"www\", \"@\" for the zone apex, or wildcards \"*\" / \"*.sub\""),
        type: recordTypeSchema,
        data: z.string().describe("Record data, e.g. an IP address"),
        ttl: ttlSchema.optional(),
      },
      annotations: WRITE,
    },
    ({ domainname, ...args }) =>
      run(glesys.domain.addRecord({ ...args, domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_update_record",
    {
      description:
        "Update a DNS record's host, data or ttl. Get the recordid from dns_list_records first. Only the fields you pass are changed. The type cannot be changed — delete the record and add a new one instead.",
      inputSchema: {
        recordid: z.number().int().describe("Record ID from dns_list_records"),
        host: z.string().max(70).optional(),
        data: z.string().optional(),
        ttl: ttlSchema.optional(),
      },
      annotations: UPDATE,
    },
    (args) => run(glesys.domain.updateRecord(args)),
  );

  server.registerTool(
    "dns_delete_record",
    {
      description: "Delete a DNS record. Get the recordid from dns_list_records first.",
      inputSchema: { recordid: z.number().int().describe("Record ID from dns_list_records") },
      annotations: DESTRUCTIVE,
    },
    (args) => run(glesys.domain.deleteRecord(args)),
  );

  server.registerTool(
    "dns_check_availability",
    {
      description:
        "Check whether a domain name is available to register. A bare name without TLD (e.g. \"example\") searches all offered TLDs.",
      inputSchema: {
        search: z.string().min(3).max(64).describe("Domain name to check, e.g. example.com"),
      },
      annotations: READ,
    },
    (args) => run(glesys.domain.available(args)),
  );

  server.registerTool(
    "dns_pricelist",
    {
      description: "Get registration, transfer and renewal prices per top-level domain.",
      annotations: READ,
    },
    () => run(glesys.domain.priceList()),
  );

  server.registerTool(
    "dns_register_domain",
    {
      description:
        "Register (purchase) a domain through Glesys. This costs real money and is billed to the project, so make sure the user wants this. The zone must exist on the project first (dns_add_domain), and check dns_check_availability and dns_pricelist before registering. Requires registrant contact details.",
      inputSchema: {
        domainname: z.string().describe("Domain name to register"),
        email: z.string().describe("Registrant email address"),
        firstname: z.string().min(2).max(32).describe("Registrant first name"),
        lastname: z.string().min(2).max(64).describe("Registrant last name"),
        nationalid: z
          .string()
          .min(5)
          .max(64)
          .describe("National ID: personal/organization number for the registrant"),
        address: z.string().min(3).max(128).describe("Registrant street address"),
        city: z.string().min(2).max(64).describe("Registrant city"),
        zipcode: z.string().min(2).max(32).describe("Registrant zip/postal code"),
        country: z.string().describe("Registrant country: ISO code or country name, e.g. SE"),
        phonenumber: z
          .string()
          .describe("Registrant phone number, national or +E.164 format, e.g. +46701234567"),
        organization: z
          .string()
          .min(3)
          .max(64)
          .optional()
          .describe("Registrant organization; omit for private individuals"),
        numyears: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Registration years; omit for the TLD minimum (allowed values vary per TLD)"),
      },
      annotations: WRITE,
    },
    ({ domainname, ...args }) =>
      run(glesys.domain.register({ ...args, domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_allowedarguments",
    {
      description:
        "List per-TLD registration requirements, such as TLDs that require a specific registrant country. Check before dns_register_domain for country-restricted TLDs.",
      annotations: READ,
    },
    () => run(glesys.domain.allowedArguments()),
  );

  server.registerTool(
    "dns_renew_domain",
    {
      description:
        "Renew a domain registration. This costs real money and is billed to the project, so make sure the user wants this. Allowed year counts vary per TLD (see dns_pricelist).",
      inputSchema: {
        domainname: domainnameSchema,
        numyears: z.number().int().min(1).describe("Years to renew for (TLD-specific values)"),
      },
      annotations: WRITE,
    },
    ({ domainname, numyears }) =>
      run(glesys.domain.renew({ domainname: punycode(domainname), numyears })),
  );

  server.registerTool(
    "dns_set_autorenew",
    {
      description:
        "Turn automatic renewal on or off for a domain registered through Glesys. Renewals are billed to the project.",
      inputSchema: {
        domainname: domainnameSchema,
        autorenew: z.boolean(),
      },
      annotations: UPDATE,
    },
    ({ domainname, autorenew }) =>
      run(
        glesys.domain.setAutoRenew({
          domainname: punycode(domainname),
          autorenew: yesno(autorenew),
        }),
      ),
  );

  server.registerTool(
    "dns_change_nameservers",
    {
      description:
        "Change the nameservers for a domain registered through Glesys. Check registrarinfo in dns_domain_details first. Pointing the domain away from Glesys nameservers means the zone here stops answering.",
      inputSchema: {
        domainname: domainnameSchema,
        ns1: z.string().describe("First nameserver hostname"),
        ns2: z.string().describe("Second nameserver hostname"),
        ns3: z.string().optional(),
        ns4: z.string().optional(),
      },
      annotations: UPDATE,
    },
    ({ domainname, ...args }) =>
      run(glesys.domain.changeNameServers({ ...args, domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_enable_dnssec",
    {
      description:
        "Enable DNSSEC for a domain that uses Glesys nameservers. Check usingglesysnameserver and dnssec.tldsupport in dns_domain_details first. The zone is signed and its DNSSEC record is returned. For domains registered through Glesys, the DS record is published to the TLD automatically, which can take up to 12 hours; otherwise the user must publish the DS record at their own registrar, using the returned details.",
      inputSchema: { domainname: domainnameSchema },
      annotations: WRITE,
    },
    ({ domainname }) => run(glesys.domain.enableDnssec({ domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_disable_dnssec",
    {
      description:
        "Disable DNSSEC for a domain. For domains registered through Glesys, the DS record is unpublished from the TLD automatically, which can take up to 12 hours. Otherwise the user should unpublish the DS record at their own registrar before disabling. Custom DNSSEC records are not affected.",
      inputSchema: { domainname: domainnameSchema },
      annotations: DESTRUCTIVE,
    },
    ({ domainname }) => run(glesys.domain.disableDnssec({ domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_add_dnssec_record",
    {
      description:
        "Add a custom DNSSEC record to a domain registered through Glesys, for when the zone is signed by another DNS provider. Check registrarinfo and dnssec.tldsupport in dns_domain_details first. With Glesys nameservers, use dns_enable_dnssec instead. The record is published to the TLD as a DS record, which can take up to 12 hours. A public key that does not match the one the zone is signed with can break resolution for validating resolvers. Maximum 10 custom records per domain.",
      inputSchema: {
        domainname: domainnameSchema,
        dnskey: z
          .string()
          .transform((value) => value.replace(/\s+/g, ""))
          .pipe(z.string().min(1).base64())
          .describe("Public key field of the DNSKEY record (base64), not the whole record line"),
        flags: z
          .literal([256, 257])
          .describe("256 for a zone signing key (ZSK), 257 for a key signing key (KSK)"),
        algorithm: z
          .literal([8, 10, 13, 14])
          .describe(
            "DNSSEC algorithm number: 8 (RSA/SHA-256), 10 (RSA/SHA-512), 13 (ECDSA/SHA-256) or 14 (ECDSA/SHA-384)",
          ),
      },
      annotations: WRITE,
    },
    ({ domainname, ...args }) =>
      run(glesys.domain.addDnssecRecord({ ...args, domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_delete_dnssec_record",
    {
      description:
        "Delete a custom DNSSEC record. Get the record ID from dnssec.records in dns_domain_details. Only user records can be deleted; system records are removed with dns_disable_dnssec. The DS record is unpublished from the TLD, which can take up to 12 hours. If the DNS provider publishes CDS records, the TLD may publish it again.",
      inputSchema: {
        recordid: z
          .string()
          .min(1)
          .describe("DNSSEC record ID (UUID) from dnssec.records in dns_domain_details"),
      },
      annotations: DESTRUCTIVE,
    },
    (args) => run(glesys.domain.deleteDnssecRecord(args)),
  );

  server.registerTool(
    "dns_generate_auth_code",
    {
      description:
        "Generate the authorization code needed to transfer a domain away from Glesys to another registrar. Treat the code as secret.",
      inputSchema: { domainname: domainnameSchema },
      annotations: DESTRUCTIVE,
    },
    ({ domainname }) => run(glesys.domain.generateAuthCode({ domainname: punycode(domainname) })),
  );

  server.registerTool(
    "dns_transfer_domain",
    {
      description:
        "Transfer a domain registration to Glesys. This costs real money and is billed to the project, so make sure the user wants this. The zone must exist on the project first (dns_add_domain). Requires the auth code from the current registrar.",
      inputSchema: {
        domainname: z.string().describe("Domain name to transfer"),
        authcode: z
          .string()
          .min(5)
          .max(64)
          .describe("Transfer authorization code from the current registrar"),
      },
      annotations: WRITE,
    },
    ({ domainname, authcode }) =>
      run(glesys.domain.transfer({ domainname: punycode(domainname), authcode })),
  );
}
