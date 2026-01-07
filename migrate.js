require("dotenv").config();

// --- Configuration ---
const CONFIG = {
  source: {
    surveyId: "", // Source survey ID
    apiKey: process.env.FORMBRICKS_SOURCE_INSTANCE_API_KEY,
    baseUrl: "", // e.g., "https://app.formbricks.com" or your self-hosted URL
  },
  target: {
    environmentId: "", // Target environment ID
    apiKey: process.env.FORMBRICKS_TARGET_INSTANCE_API_KEY,
    baseUrl: "",
  },
  // requestDelayMs: Time to wait between requests (in ms).
  requestDelayMs: 300,
  // maxRetries: How many times to retry a failed 500 error.
  maxRetries: 3,
  // submissionsToInclude: Submissions to push to the target instance ("all", "finished", or "none")
  submissionsToInclude: "finished",
};

// --- Helper: Utilities ---
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pick(obj, keys) {
  const result = {};
  keys.forEach((key) => {
    if (
      obj.hasOwnProperty(key) &&
      obj[key] !== undefined &&
      obj[key] !== null
    ) {
      result[key] = obj[key];
    }
  });
  return result;
}

// --- Helper: Generic API Client ---
async function apiCall({ url, method = "GET", apiKey, body = null }) {
  const options = {
    method,
    headers: {
      "x-api-key": apiKey,
      "Content-Type": "application/json",
    },
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  const apiRes = await fetch(url, options);

  if (!apiRes.ok) {
    let errorDetails;
    try {
      errorDetails = await apiRes.text();
      errorDetails = JSON.parse(errorDetails);
    } catch (e) {
      // Keep raw text if parsing fails
    }

    // Throw a custom error object
    const error = new Error(apiRes.statusText);
    error.status = apiRes.status;
    error.details = errorDetails;
    error.url = url;
    throw error;
  }

  return apiRes.json();
}

// --- Core Logic ---
async function getSourceSurvey() {
  const { baseUrl, apiKey, surveyId } = CONFIG.source;
  const json = await apiCall({
    url: `${baseUrl}/api/v1/management/surveys/${surveyId}`,
    apiKey,
  });
  return json.data;
}

async function createTargetSurvey(sourceSurvey) {
  const { baseUrl, apiKey, environmentId } = CONFIG.target;
  const allowedKeys = [
    "name",
    "createdAt",
    "type",
    "status",
    "welcomeCard",
    "questions",
    "blocks",
    "endings",
    "hiddenFields",
    "variables",
    "displayOption",
    "recontactDays",
    "displayLimit",
    "autoClose",
    "delay",
    "displayPercentage",
    "autoComplete",
    "isVerifyEmailEnabled",
    "languages",
    "variables",
    "displayOption",
    "recontactDays",
    "displayLimit",
    "autoClose",
    "delay",
    "displayPercentage",
    "autoComplete",
    "isVerifyEmailEnabled",
    "isSingleResponsePerEmailEnabled",
    "isBackButtonHidden",
    "redirectUrl",
    "projectOverwrites",
    "styling",
    "surveyClosedMessage",
    "singleUse",
    "pin",
    "showLanguageSwitch",
    "recaptcha",
    "metadata",
    "languages",
    "triggers",
    "segment",
    "followUps",
  ];

  const payload = {
    ...pick(sourceSurvey, allowedKeys),
    environmentId: environmentId,
  };

  const json = await apiCall({
    url: `${baseUrl}/api/v1/management/surveys`,
    method: "POST",
    apiKey,
    body: payload,
  });

  return json.data;
}

async function getSourceSubmissions() {
  const { baseUrl, apiKey, surveyId } = CONFIG.source;
  // Note: For surveys with more than 2000 submissions, use v2 API with pagination.
  const url = `${baseUrl}/api/v1/management/responses?surveyId=${surveyId}&limit=2000`;
  const json = await apiCall({ url, apiKey });
  return json.data;
}

async function uploadSingleSubmissionWithRetry(payload, attempt = 1) {
  const { baseUrl, apiKey } = CONFIG.target;

  try {
    await apiCall({
      url: `${baseUrl}/api/v1/management/responses`,
      method: "POST",
      apiKey,
      body: payload,
    });
    return true;
  } catch (err) {
    if (err.status >= 500 && attempt <= CONFIG.maxRetries) {
      const delay = 1000 * attempt;
      console.warn(
        `   ⚠️ Server error (${err.status}). Retrying in ${delay}ms... (Attempt ${attempt}/${CONFIG.maxRetries})`
      );
      await sleep(delay);
      return uploadSingleSubmissionWithRetry(payload, attempt + 1);
    }
    throw err;
  }
}

async function createTargetSubmissions(
  targetSurveyId,
  submissions,
  submissionsToInclude = "finished"
) {
  const { environmentId } = CONFIG.target;
  const allowedKeys = ["createdAt", "data", "finished", "language"];

  let successCount = 0;
  let failCount = 0;

  console.log(
    `\nStarting sequential upload of ${submissions.length} submissions...`
  );

  let submissionsToProcess = submissions;
  if (submissionsToInclude === "finished") {
    submissionsToProcess = submissions.filter((sub) => sub.finished === true);
    console.log(
      `Filtering to only finished submissions: ${submissionsToProcess.length} to process.`
    );
  }

  for (const [index, submission] of submissionsToProcess.entries()) {
    const currentNum = index + 1;
    const payload = {
      ...pick(submission, allowedKeys),
      surveyId: targetSurveyId,
      environmentId: environmentId,
    };

    try {
      await uploadSingleSubmissionWithRetry(payload);
      successCount++;
      process.stdout.write(
        `\r✅ Processed: ${currentNum}/${submissionsToProcess.length}`
      );
    } catch (err) {
      failCount++;
      console.error(`\n❌ Failed item ${currentNum}: ${err.message}`);
      if (err.details)
        console.error(JSON.stringify(err.details).substring(0, 200));
    }

    await sleep(CONFIG.requestDelayMs);
  }

  console.log(`\n\nUpload Complete.`);
  console.log(`✅ Successful: ${successCount}`);
  console.log(`❌ Failed: ${failCount}`);
}

// --- Main Execution Flow ---

async function migrate() {
  try {
    console.log("--- 1. Fetching Source Survey ---");
    const sourceSurvey = await getSourceSurvey();
    console.log(`Found survey: "${sourceSurvey.name}"`);

    console.log("\n--- 2. Creating Target Survey ---");
    const targetSurvey = await createTargetSurvey(sourceSurvey);
    console.log(`Created new survey with ID: ${targetSurvey.id}`);

    console.log("\n--- 3. Fetching Submissions ---");
    const submissions = await getSourceSubmissions();
    console.log(`Found ${submissions.length} submissions.`);

    if (submissions.length > 0 && CONFIG.submissionsToInclude !== "none") {
      console.log("\n--- 4. Uploading Submissions ---");
      await createTargetSubmissions(
        targetSurvey.id,
        submissions,
        CONFIG.submissionsToInclude // "all" or "finished" at this point
      );
    } else {
      console.log("No submissions to migrate.");
    }
  } catch (error) {
    console.error("\n💥 Critical Migration Error:");
    console.error(error.message);
    if (error.details) console.error(error.details);
  }
}

migrate();
