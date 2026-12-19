
const DATABASE_ID = "6adbb0f80030315de2ad";
const TABLE_ID = "6adbb15b000c61009652";

export default async ({ req, res, log, error }) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };

  const send = (data, status = 200) => res.json(data, status, headers);

  const endpoint = (process.env.APPWRITE_ENDPOINT || "").replace(/\/$/, "");
  const projectId = process.env.APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;

  const api = async (path, method = "GET", body = null) => {
    const options = {
      method,
      headers: {
        "X-Appwrite-Project": projectId,
        "X-Appwrite-Key": apiKey,
        "Content-Type": "application/json"
      }
    };

    if (body !== null) options.body = JSON.stringify(body);

    const response = await fetch(`${endpoint}${path}`, options);
    const text = await response.text();

    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { message: text };
    }

    if (!response.ok) {
      const err = new Error(data.message || `HTTP ${response.status}`);
      err.status = response.status;
      err.type = data.type || null;
      throw err;
    }

    return data;
  };

  const listRows = async (queries = []) => {
    const params = new URLSearchParams();
    queries.forEach(q => params.append("queries[]", q));

    const suffix = params.toString() ? `?${params}` : "";

    return api(
      `/tablesdb/${DATABASE_ID}/tables/${TABLE_ID}/rows${suffix}`
    );
  };

  const equalQuery = (field, value) =>
    `equal("${field}", ${JSON.stringify([String(value)])})`;

  try {
    if (req.method === "OPTIONS") return send({ success: true });

    if (!endpoint || !projectId || !apiKey) {
      return send({ success: false, message: "Missing Appwrite environment variables" }, 500);
    }

    const path = req.path || "/";
    const query = req.query || {};
    const body = req.method === "POST" ? (req.bodyJson || {}) : {};

    // PING
    if (req.method === "GET" && path.endsWith("/ping")) {
      const result = await listRows();

      return send({
        success: true,
        stage: "database_connection",
        databaseConnection: "successful",
        rowsReturned: result.rows?.length || 0
      });
    }

    // CREATE
    if (req.method === "POST" && path.endsWith("/create")) {
      if (!body.ownerId || !body.title) {
        return send({ success: false, message: "ownerId and title are required" }, 400);
      }

      const inviteCode = body.inviteCode || crypto.randomUUID();

      const details = {
        message: body.message || "",
        questions: Array.isArray(body.questions) ? body.questions : [],
        replies: []
      };

      const row = await api(
        `/tablesdb/${DATABASE_ID}/tables/${TABLE_ID}/rows`,
        "POST",
        {
          rowId: crypto.randomUUID(),
          data: {
            ownerId: String(body.ownerId),
            title: String(body.title),
            invitationOwner: String(body.ownerName || ""),
            ownerPhone: String(body.ownerPhone || ""),
            inviteCode: String(inviteCode),
            createdAt: new Date().toISOString(),
            guestName: "",
            questions: JSON.stringify(details),
            answers: "",
            status: "pending"
          }
        }
      );

      return send({ success: true, invitation: row });
    }

    // GET
    if (req.method === "GET" && path.endsWith("/get")) {
      if (!query.inviteCode) {
        return send({ success: false, message: "inviteCode is required" }, 400);
      }

      const result = await listRows([
        equalQuery("inviteCode", query.inviteCode),
        "limit(1)"
      ]);

      if (!result.rows?.length) {
        return send({ success: false, message: "Invitation not found" }, 404);
      }

      const row = result.rows[0];
      let details = {};

      try {
        details = JSON.parse(row.questions || "{}");
      } catch {}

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

    // REPLY
    if (req.method === "POST" && path.endsWith("/reply")) {
      if (!body.inviteCode || !body.guestName) {
        return send({ success: false, message: "inviteCode and guestName are required" }, 400);
      }

      const result = await listRows([
        equalQuery("inviteCode", body.inviteCode),
        "limit(1)"
      ]);

      if (!result.rows?.length) {
        return send({ success: false, message: "Invitation not found" }, 404);
      }

      const row = result.rows[0];
      let details = {};

      try {
        details = JSON.parse(row.questions || "{}");
      } catch {}

      const confirmedAt = new Date().toISOString();
      const replies = Array.isArray(details.replies) ? details.replies : [];

      replies.push({
        guestName: String(body.guestName),
        answers: body.answers || {},
        confirmedAt
      });

      details.replies = replies;

      const updated = await api(
        `/tablesdb/${DATABASE_ID}/tables/${TABLE_ID}/rows/${encodeURIComponent(row.$id)}`,
        "PATCH",
        {
          data: {
            guestName: String(body.guestName),
            questions: JSON.stringify(details),
            answers: JSON.stringify(body.answers || {}).slice(0, 1000),
            status: "confirmed",
            confirmedAt
          }
        }
      );

      return send({ success: true, invitation: updated });
    }

    // LIST
    if (req.method === "GET" && path.endsWith("/list")) {
      if (!query.ownerId) {
        return send({ success: false, message: "ownerId is required" }, 400);
      }

      const result = await listRows([
        equalQuery("ownerId", query.ownerId),
        "limit(100)"
      ]);

      return send({
        success: true,
        invitations: result.rows || []
      });
    }

    return send({ success: true, message: "Date Invitation API is running" });

  } catch (err) {
    log("FUNCTION ERROR: " + (err.message || "Unknown"));
    error(err.stack || err.message || "Unknown error");

    return send({
      success: false,
      message: err.message || "Something went wrong",
      code: err.status || null,
      type: err.type || null
    }, 500);
  }
};
