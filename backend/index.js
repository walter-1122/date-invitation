
import { Client, TablesDB, ID, Query } from "node-appwrite";

const DATABASE_ID = "6adbb0f80030315de2ad";
const TABLE_ID = "6adbb15b000c61009652";

export default async ({ req, res, log, error }) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };

  const send = (data, status = 200) =>
    res.json(data, status, headers);

  try {
    if (req.method === "OPTIONS") {
      return send({ success: true });
    }

    const path = req.path || "/";
    const query = req.query || {};

    // CONNECTION DIAGNOSTIC
    if (req.method === "GET" && path.endsWith("/ping")) {
      const endpoint = process.env.APPWRITE_ENDPOINT;

      if (!endpoint) {
        return send({
          success: false,
          stage: "configuration",
          message: "APPWRITE_ENDPOINT is missing"
        }, 500);
      }

      try {
        const response = await fetch(
          `${endpoint.replace(/\/$/, "")}/health/version`
        );

        const responseText = await response.text();

        return send({
          success: response.ok,
          stage: "direct_connection",
          httpStatus: response.status,
          appwriteResponse: responseText
        }, response.ok ? 200 : 502);

      } catch (err) {
        log("PING CONNECTION ERROR: " + (err?.message || "Unknown"));

        return send({
          success: false,
          stage: "direct_connection",
          errorName: err?.name || "Unknown",
          message: err?.message || "Connection failed",
          cause: err?.cause?.message || null
        }, 502);
      }
    }

    // APPWRITE SDK CONNECTION
    const client = new Client()
      .setEndpoint(process.env.APPWRITE_ENDPOINT)
      .setProject(process.env.APPWRITE_PROJECT_ID)
      .setKey(process.env.APPWRITE_API_KEY);

    const tablesDB = new TablesDB(client);

    const body = req.method === "POST"
      ? (req.bodyJson || {})
      : {};

    // CREATE INVITATION
    if (req.method === "POST" && path.endsWith("/create")) {
      if (!body.ownerId || !body.title) {
        return send({
          success: false,
          message: "ownerId and title are required"
        }, 400);
      }

      const inviteCode = body.inviteCode || ID.unique();

      const invitationData = {
        message: body.message || "",
        questions: Array.isArray(body.questions) ? body.questions : [],
        replies: []
      };

      const row = await tablesDB.createRow({
        databaseId: DATABASE_ID,
        tableId: TABLE_ID,
        rowId: ID.unique(),
        data: {
          ownerId: String(body.ownerId),
          title: String(body.title),
          invitationOwner: String(body.ownerName || ""),
          ownerPhone: String(body.ownerPhone || ""),
          inviteCode: String(inviteCode),
          createdAt: new Date().toISOString(),
          guestName: "",
          questions: JSON.stringify(invitationData),
          answers: "",
          status: "pending"
        }
      });

      return send({
        success: true,
        invitation: row
      });
    }

    // GET INVITATION USING INVITE CODE
    if (req.method === "GET" && path.endsWith("/get")) {
      const inviteCode = query.inviteCode;

      if (!inviteCode) {
        return send({
          success: false,
          message: "inviteCode is required"
        }, 400);
      }

      const result = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: TABLE_ID,
        queries: [
          Query.equal("inviteCode", String(inviteCode))
        ],
        total: false
      });

      if (!result.rows.length) {
        return send({
          success: false,
          message: "Invitation not found"
        }, 404);
      }

      const row = result.rows[0];

      let details = {};
      try {
        details = JSON.parse(row.questions || "{}");
      } catch {
        details = {};
      }

      return send({
        success: true,
        invitation: {
          ...row,
          message: details.message || "",
          questions: details.questions || [],
          replies: details.replies || []
        }
      });
    }

    // SAVE GUEST RESPONSE
    if (req.method === "POST" && path.endsWith("/reply")) {
      if (!body.inviteCode || !body.guestName) {
        return send({
          success: false,
          message: "inviteCode and guestName are required"
        }, 400);
      }

      const result = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: TABLE_ID,
        queries: [
          Query.equal("inviteCode", String(body.inviteCode))
        ],
        total: false
      });

      if (!result.rows.length) {
        return send({
          success: false,
          message: "Invitation not found"
        }, 404);
      }

      const row = result.rows[0];

      let details = {};
      try {
        details = JSON.parse(row.questions || "{}");
      } catch {
        details = {};
      }

      const replies = Array.isArray(details.replies)
        ? details.replies
        : [];

      replies.push({
        guestName: String(body.guestName),
        answers: body.answers || {},
        confirmedAt: new Date().toISOString()
      });

      details.replies = replies;

      const updated = await tablesDB.updateRow({
        databaseId: DATABASE_ID,
        tableId: TABLE_ID,
        rowId: row.$id,
        data: {
          guestName: String(body.guestName),
          questions: JSON.stringify(details),
          answers: JSON.stringify(body.answers || {}).slice(0, 1000),
          status: "confirmed",
          confirmedAt: new Date().toISOString()
        }
      });

      return send({
        success: true,
        invitation: updated
      });
    }

    // LIST INVITATIONS FOR OWNER
    if (req.method === "GET" && path.endsWith("/list")) {
      const ownerId = query.ownerId;

      if (!ownerId) {
        return send({
          success: false,
          message: "ownerId is required"
        }, 400);
      }

      const result = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: TABLE_ID,
        queries: [
          Query.equal("ownerId", String(ownerId)),
          Query.limit(100)
        ],
        total: false
      });

      return send({
        success: true,
        invitations: result.rows
      });
    }

    return send({
      success: true,
      message: "Date Invitation API is running"
    });

  } catch (err) {
    log("APPWRITE FUNCTION ERROR");
    log("Message: " + (err?.message || "Unknown error"));
    log("Name: " + (err?.name || "Unknown"));
    log("Stack: " + (err?.stack || "No stack available"));
    log("Cause: " + (err?.cause?.message || "No cause available"));

    error(JSON.stringify({
      message: err?.message,
      name: err?.name,
      cause: err?.cause?.message,
      stack: err?.stack
    }));

    return send({
      success: false,
      message: err?.message || "Something went wrong",
      errorName: err?.name || "Unknown",
      cause: err?.cause?.message || null
    }, 500);
  }
};
