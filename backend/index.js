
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

    if (body !== null) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(`${endpoint}${path}`, options);
    const text = await response.text();

    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { message: text };
    }

    if (!response.ok) {
      const err = new Error(data.message || `Appwrite HTTP ${response.status}`);
      err.status = response.status;
      err.type = data.type || null;
      throw err;
    }

    return data;
  };

  const query = (field, value) =>
    `equal("${field}", ${JSON.stringify([String(value)])})`;

  const listRows = async (queries = []) => {
    const params = new URLSearchParams();

    queries.forEach(q => params.append("queries[]", q));

    const suffix = params.toString() ? `?${params}` : "";

    return api(
      `/tablesdb/${DATABASE_ID}/tables/${TABLE_ID}/rows${suffix}`
    );
  };

  try {
    if (req.method === "OPTIONS") {
      return send({ success: true });
    }

    if (!endpoint || !projectId || !apiKey) {
      return send({
        success: false,
        message: "Appwrite environment variables are missing"
      }, 500);
    }

    const path = req.path || "/";
    const queryParams = req.query || {};
    const body = req.method === "POST" ? (req.bodyJson || {}) : {};

    // CONNECTION TEST
    if (req.method === "GET" && path.endsWith("/ping")) {
      try {
        const versionResponse = await fetch(`${endpoint}/health/version`);
        const version = await versionResponse.json();

        const result = await listRows(["limit(1)"]);

        return send({
          success: true,
          stage: "database_connection",
          directConnection: "successful",
          databaseConnection: "successful",
          rowsReturned: result.rows?.length || 0,
          appwriteVersion: version.version
        });
      } catch (err) {
        return send({
          success: false,
          stage: "database_connection",
          message: err.message,
          errorName: err.name,
          code: err.status || null,
          type: err.type || null
        }, 500);
      }
    }

    // CREATE INVITATION
    if (req.method === "POST" && path.endsWith("/create")) {
      if (!body.ownerId || !body.title) {
        return send({
          success: false,
          message: "ownerId and title are required"
        }, 400);
      }

      const inviteCode = body.inviteCode || crypto.randomUUID();

      const invitationData = {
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
            questions: JSON.stringify(invitationData),
            answers: "",
            status: "pending"
          }
        }
      );

      return send({
        success: true,
        invitation: row
      });
    }

    // GET INVITATION
    if (req.method === "GET" && path.endsWith("/get")) {
      const inviteCode = queryParams.inviteCode;

      if (!inviteCode) {
        return send({
          success: false,
          message: "inviteCode is required"
        }, 400);
      }

      const result = await listRows([
        query("inviteCode", inviteCode),
        "limit(1)"
      ]);

      if (!result.rows?.length) {
        return send({
          success: false,
          message: "Invitation not found"
        }, 404);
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

    // SAVE GUEST RESPONSE
    if (req.method === "POST" && path.endsWith("/reply")) {
      if (!body.inviteCode || !body.guestName) {
        return send({
          success: false,
          message: "inviteCode and guestName are required"
        }, 400);
      }

      const result = await listRows([
        query("inviteCode", body.inviteCode),
        "limit(1)"
      ]);

      if (!result.rows?.length) {
        return send({
          success: false,
          message: "Invitation not found"
        }, 404);
      }

      const row = result.rows[0];

      let details = {};
      try {
        details = JSON.parse(row.questions || "{}");
      } catch {}

      const confirmedAt = new Date().toISOString();

      const replies = Array.isArray(details.replies)
        ? details.replies
        : [];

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

      return send({
        success: true,
        invitation: updated
      });
    }

    // LIST OWNER INVITATIONS
    if (req.method === "GET" && path.endsWith("/list")) {
      const ownerId = queryParams.ownerId;

      if (!ownerId) {
        return send({
          success: false,
          message: "ownerId is required"
        }, 400);
      }

      const result = await listRows([
        query("ownerId", ownerId),
        "limit(100)"
      ]);

      return send({
        success: true,
        invitations: result.rows || []
      });
    }

    return send({
      success: true,
      message: "Date Invitation API is running"
    });

  } catch (err) {
    log("FUNCTION ERROR: " + (err.message || "Unknown error"));

    error(JSON.stringify({
      message: err.message,
      name: err.name,
      code: err.status || null,
      type: err.type || null
    }));

    return send({
      success: false,
      message: err.message || "Something went wrong",
      errorName: err.name || "Unknown",
      code: err.status || null,
      type: err.type || null
    }, 500);
  }
};

