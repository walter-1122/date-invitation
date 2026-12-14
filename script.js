
/* Rose Romance Date Invitation
   Appwrite version: invitations and guest replies are stored online.
*/
"use strict";

const API_URL = "https://date-invitation.sfo.appwrite.run";
const PROFILE_KEY = "roseMomentsProfile_v1";

const $ = id => document.getElementById(id);

let me = null;
let activeInvite = null;
let guestName = "";
let answers = {};
let questionIndex = 0;

const screens = ["home", "dashboard", "link", "guest", "missing"];

const optionDecor = {
  "Cute Café": "☕",
  "Dinner": "🍽️",
  "Park walk": "🌿",
  "Movie night": "🎬",
  "Pizza": "🍕",
  "Pasta": "🍝",
  "Coffee & dessert": "🍰",
  "Anything together": "💕",
  "Car": "🚗",
  "Ride share": "🚕",
  "A little walk": "🚶",
  "Decide together": "♡"
};

function showScreen(id) {
  screens.forEach(screenId => {
    $(screenId).classList.toggle("active", screenId === id);
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function makeId() {
  if (window.crypto && crypto.randomUUID) {
    return crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  }

  return Math.random().toString(36).slice(2) +
    Date.now().toString(36);
}

function cleanBaseURL() {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  return url.toString();
}

function invitationURL(invitation) {
  const url = new URL(cleanBaseURL());
  url.searchParams.set("invite", invitation.id);
  return url.toString();
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json"
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error("Server returned an invalid response.");
  }

  if (!response.ok || result.success === false) {
    throw new Error(result.message || "Something went wrong.");
  }

  return result;
}

function decodeInvitation(row) {
  let details = {};

  try {
    details = JSON.parse(row.questions || "{}");
  } catch {
    details = {};
  }

  return {
    id: row.inviteCode,
    ownerId: row.ownerId,
    ownerName: row.invitationOwner || "",
    ownerPhone: row.ownerPhone || "",
    title: row.title || "",
    message: details.message || "",
    questions: Array.isArray(details.questions)
      ? details.questions
      : [],
    replies: Array.isArray(details.replies)
      ? details.replies
      : [],
    created: row.createdAt || row.$createdAt,
    rowId: row.$id
  };
}

function setProfile(name, phone) {
  me = {
    id: makeId(),
    name: name.trim(),
    phone: (phone || "").replace(/\D/g, "")
  };

  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(me));
  } catch {
    // The profile can still be used for this page session.
  }

  renderDashboard();
}

async function renderDashboard() {
  if (!me) {
    showScreen("home");
    return;
  }

  $("displayName").textContent = me.name;
  showScreen("dashboard");
  await renderInvitations();
}

async function renderInvitations() {
  const host = $("cards");

  host.innerHTML = `
    <div class="empty-state">
      <span>♡</span>
      <h3>Loading your stories...</h3>
      <p>Please wait a moment.</p>
    </div>
  `;

  try {
    const result = await apiRequest(
      `/list?ownerId=${encodeURIComponent(me.id)}`
    );

    const mine = (result.invitations || []).map(decodeInvitation);

    $("inviteCount").textContent = mine.length;

    $("replyCount").textContent = mine.reduce(
      (total, invitation) => total + invitation.replies.length,
      0
    );

    if (!mine.length) {
      host.innerHTML = `
        <div class="empty-state">
          <span>♡</span>
          <h3>Your story starts here</h3>
          <p>Create your first invitation and it will appear here.</p>
        </div>
      `;
      return;
    }

    host.innerHTML = mine.slice().reverse().map(invitation => `
      <article class="invite-card">
        <div class="invite-card-top">
          <small>${invitation.replies.length} REPLIES</small>
          <small>${escapeHTML(
            new Date(invitation.created).toLocaleDateString()
          )}</small>
        </div>

        <h3>${escapeHTML(invitation.title)}</h3>

        <p>${escapeHTML(
          invitation.message || "A little moment made personal."
        )}</p>

        <div class="card-actions">
          <button class="btn btn-primary" data-copy="${escapeHTML(invitation.id)}">
            Copy link ↗
          </button>

          <button class="btn btn-ghost" data-preview="${escapeHTML(invitation.id)}">
            Preview
          </button>
        </div>

        ${invitation.replies.map(reply => `
          <div class="reply-card">
            <strong>♡ ${escapeHTML(reply.guestName || reply.name)}</strong>

            <p>
              ${Object.entries(reply.answers || {}).map(([key, value]) => `
                <b>${escapeHTML(key)}:</b> ${escapeHTML(value || "—")}
              `).join("<br>")}
            </p>

            <p>${escapeHTML(
              reply.confirmedAt || reply.at
                ? new Date(reply.confirmedAt || reply.at).toLocaleString()
                : ""
            )}</p>
          </div>
        `).join("")}
      </article>
    `).join("");

  } catch (error) {
    host.innerHTML = `
      <div class="empty-state">
        <span>♡</span>
        <h3>Couldn't load your invitations</h3>
        <p>${escapeHTML(error.message)}</p>
        <button class="btn btn-primary" id="retryLoad">Try again</button>
      </div>
    `;

    $("inviteCount").textContent = "0";
    $("replyCount").textContent = "0";
  }
}

function getLines(id) {
  return $(id).value
    .split(/\r?\n/)
    .map(value => value.trim())
    .filter(Boolean)
    .slice(0, 12);
}

async function buildInvitation(event) {
  event.preventDefault();

  if (!me) {
    showScreen("home");
    return;
  }

  const questions = [];

  const addChoice = (checkboxId, key, label, fieldId) => {
    if (!$(checkboxId).checked) return;

    const options = getLines(fieldId);

    if (!options.length) {
      throw new Error(
        `Please add at least one option for "${label}" or switch that question off.`
      );
    }

    questions.push({
      key,
      label,
      type: "choice",
      options
    });
  };

  try {
    addChoice("usePlace", "Place", "Where would you like to go?", "places");
    addChoice("useFood", "Food", "What sounds good to eat?", "foods");
    addChoice("useTravel", "Transport", "How should we get there?", "travels");
  } catch (error) {
    $("builderMessage").textContent = error.message;
    return;
  }

  if ($("useDate").checked) {
    questions.push({
      key: "Date",
      label: "Which date works for you?",
      type: "date"
    });
  }

  if ($("useTime").checked) {
    questions.push({
      key: "Time",
      label: "What time suits you?",
      type: "time"
    });
  }

  if ($("useNote").checked) {
    questions.push({
      key: "Note",
      label: "Anything you'd like me to know?",
      type: "text"
    });
  }

  if (!questions.length) {
    $("builderMessage").textContent =
      "Please switch on at least one question.";
    return;
  }

  const title = $("title").value.trim();
  const message = $("message").value.trim();

  if (!title) {
    $("builderMessage").textContent = "Please enter an invitation title.";
    return;
  }

  $("builderMessage").textContent = "Creating your invitation...";

  try {
    const result = await apiRequest("/create", {
      method: "POST",
      body: {
        ownerId: me.id,
        ownerName: me.name,
        ownerPhone: me.phone,
        title,
        message,
        questions
      }
    });

    activeInvite = decodeInvitation(result.invitation);

    $("url").value = invitationURL(activeInvite);
    $("copyMessage").textContent = "";
    $("builderMessage").textContent = "";

    showScreen("link");

  } catch (error) {
    $("builderMessage").textContent =
      `Couldn't create invitation: ${error.message}`;
  }
}

async function copyText(value, statusElement) {
  try {
    await navigator.clipboard.writeText(value);

    if (statusElement) {
      statusElement.textContent = "Copied! Ready to share. ♡";
    }
  } catch {
    const temporary = document.createElement("textarea");

    temporary.value = value;
    temporary.style.position = "fixed";
    temporary.style.opacity = "0";

    document.body.appendChild(temporary);
    temporary.select();

    let copied = false;

    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }

    temporary.remove();

    if (statusElement) {
      statusElement.textContent = copied
        ? "Copied! Ready to share. ♡"
        : "Please select and copy the link manually.";
    }
  }
}

async function loadInvitation(inviteCode) {
  const result = await apiRequest(
    `/get?inviteCode=${encodeURIComponent(inviteCode)}`
  );

  return decodeInvitation(result.invitation);
}

function openGuest(invitation) {
  activeInvite = invitation;
  guestName = "";
  answers = {};
  questionIndex = 0;

  $("guestEnvelopeStage").hidden = false;
  $("guestEnvelope").classList.remove("open");
  $("openEnvelope").disabled = false;

  $("guestContent").hidden = true;
  $("nameForm").hidden = false;
  $("progressArea").hidden = true;
  $("question").innerHTML = "";
  $("guestActions").hidden = true;
  $("final").hidden = true;

  $("guestTitle").textContent = invitation.title;

  $("guestIntro").textContent =
    invitation.message ||
    `${invitation.ownerName} has a little question for you.`;

  showScreen("guest");
}

function startGuest(event) {
  event.preventDefault();

  guestName = $("guestName").value.trim();

  if (!guestName) return;

  $("nameForm").hidden = true;
  $("progressArea").hidden = false;

  if (!activeInvite.questions.length) {
    finishGuest();
    return;
  }

  renderQuestion();
}

function renderQuestion() {
  const question = activeInvite.questions[questionIndex];

  const percentage = Math.round(
    (questionIndex / activeInvite.questions.length) * 100
  );

  $("progressText").textContent =
    `QUESTION ${questionIndex + 1} OF ${activeInvite.questions.length}`;

  $("progressPercent").textContent = `${percentage}%`;
  $("progressBar").style.width = `${percentage}%`;

  $("question").innerHTML = `
    <h2 class="question-title">${escapeHTML(question.label)}</h2>
    <p class="question-subtitle">
      Just for you, ${escapeHTML(guestName)}. Choose what feels right.
    </p>
  `;

  if (question.type === "choice") {
    $("question").innerHTML += `
      <div class="options-grid">
        ${question.options.map(option => `
          <button
            type="button"
            class="option-card ${answers[question.key] === option ? "selected" : ""}"
            data-option="${escapeHTML(option)}"
          >
            <span class="option-emoji">
              ${escapeHTML(optionDecor[option] || "♡")}
            </span>

            <span class="option-label">${escapeHTML(option)}</span>

            <span class="option-check">♡ SELECTED</span>
          </button>
        `).join("")}
      </div>
    `;
  } else {
    const type =
      question.type === "date" || question.type === "time"
        ? question.type
        : "text";

    $("question").innerHTML += `
      <input
        id="answer"
        type="${type}"
        ${type === "text"
          ? 'maxlength="250" placeholder="Write a little note…"'
          : ""}
        value="${escapeHTML(answers[question.key] || "")}"
        aria-label="Your answer"
      >
    `;
  }

  $("guestActions").hidden = false;
  $("prev").disabled = questionIndex === 0;

  $("next").textContent =
    questionIndex === activeInvite.questions.length - 1
      ? "Confirm answers ♡"
      : "Continue →";
}

function getCurrentAnswer() {
  const question = activeInvite.questions[questionIndex];

  if (question.type === "choice") {
    if (!answers[question.key]) {
      alert("Choose an option before continuing. ♡");
      return false;
    }
  } else {
    const input = $("answer");
    const value = input ? input.value.trim() : "";

    if (!value) {
      alert("Please answer this question. ♡");
      return false;
    }

    answers[question.key] = value;
  }

  return true;
}

async function finishGuest() {
  $("next").disabled = true;

  try {
    await apiRequest("/reply", {
      method: "POST",
      body: {
        inviteCode: activeInvite.id,
        guestName,
        answers
      }
    });

    $("progressBar").style.width = "100%";
    $("progressPercent").textContent = "100%";
    $("progressText").textContent = "ALL DONE";

    $("question").innerHTML = "";
    $("guestActions").hidden = true;
    $("final").hidden = false;

    $("final").innerHTML = `
      <div class="final-flower">💐</div>
      <h2>It's a date, ${escapeHTML(guestName)}!</h2>
      <p>Thank you for making this little moment special. ♡</p>

      <div class="reply-summary">
        ${Object.entries(answers).map(([key, value]) => `
          <p><b>${escapeHTML(key)}:</b> ${escapeHTML(value)}</p>
        `).join("")}
      </div>

      <p>
        Here's to good company, little surprises, and a memory worth keeping.
      </p>
    `;

  } catch (error) {
    alert(`Your answers couldn't be saved: ${error.message}`);
    $("next").disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    me = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
  } catch {
    me = null;
  }

  $("profileForm").addEventListener("submit", event => {
    event.preventDefault();

    setProfile(
      $("ownerName").value,
      $("ownerPhone").value
    );
  });

  $("builder").addEventListener("submit", buildInvitation);

  $("switchProfile").addEventListener("click", () => {
    showScreen("home");
  });

  $("back").addEventListener("click", renderDashboard);

  $("copy").addEventListener("click", () => {
    copyText($("url").value, $("copyMessage"));
  });

  $("preview").addEventListener("click", () => {
    if (activeInvite) {
      window.open(
        invitationURL(activeInvite),
        "_blank",
        "noopener,noreferrer"
      );
    }
  });

  $("cards").addEventListener("click", async event => {
    const copyButton = event.target.closest("[data-copy]");
    const previewButton = event.target.closest("[data-preview]");
    const retryButton = event.target.closest("#retryLoad");

    if (retryButton) {
      renderInvitations();
      return;
    }

    if (copyButton) {
      const invitation = await loadInvitation(copyButton.dataset.copy)
        .catch(() => null);

      if (invitation) {
        copyText(invitationURL(invitation), $("builderMessage"));
      } else {
        $("builderMessage").textContent = "Couldn't load that invitation.";
      }

    } else if (previewButton) {
      const invitation = await loadInvitation(previewButton.dataset.preview)
        .catch(() => null);

      if (invitation) {
        window.open(
          invitationURL(invitation),
          "_blank",
          "noopener,noreferrer"
        );
      }
    }
  });

  $("nameForm").addEventListener("submit", startGuest);

  $("openEnvelope").addEventListener("click", () => {
    $("guestEnvelope").classList.add("open");
    $("openEnvelope").disabled = true;

    setTimeout(() => {
      $("guestEnvelopeStage").hidden = true;
      $("guestContent").hidden = false;
      $("guestName").focus();
    }, 650);
  });

  $("question").addEventListener("click", event => {
    const button = event.target.closest("[data-option]");

    if (!button) return;

    const question = activeInvite.questions[questionIndex];

    answers[question.key] = button.dataset.option;
    renderQuestion();
  });

  $("next").addEventListener("click", async () => {
    if (!getCurrentAnswer()) return;

    if (questionIndex < activeInvite.questions.length - 1) {
      questionIndex++;
      renderQuestion();
    } else {
      await finishGuest();
    }
  });

  $("prev").addEventListener("click", () => {
    if (questionIndex > 0) {
      questionIndex--;
      renderQuestion();
    }
  });

  $("goHome").addEventListener("click", () => {
    history.replaceState({}, "", cleanBaseURL());
    showScreen("home");
  });

  const inviteId = new URLSearchParams(location.search).get("invite");

  if (inviteId) {
    showScreen("missing");

    try {
      const invitation = await loadInvitation(inviteId);
      openGuest(invitation);
    } catch {
      showScreen("missing");
    }

  } else if (me) {
    await renderDashboard();
  } else {
    showScreen("home");
  }
});
