# Formbricks Migration

Migrate Formbricks surveys including responses across instances.

## Setup

1. Install the only required dependency `dotenv` to manage environment variables (API keys):

   ```bash
   npm install dotenv
   ```

2. Create a `.env` file in the root directory with the following content:

   ```env
   FORMBRICKS_SOURCE_INSTANCE_API_KEY=<your_source_instance_api_key>
   FORMBRICKS_TARGET_INSTANCE_API_KEY=<your_target_instance_api_key>
   ```

3. Update the `CONFIG` object in `migrate.js`.

- Set the `surveyId` for the source instance and the `environmentId` for the target instance.
- Set the `baseUrl` for both source and target instances (e.g., "https://app.formbricks.com" or your self-hosted URL).
- Choose which submissions to migrate by setting `submissionsToInclude` to `"all"` (including partial responses), `"finished"` (only completed responses), or `"none"` (only migrate the survey structure).

## Usage

Run the migration script:

```bash
node migrate.js
```

The script will:

- Fetch the selected survey's structure from the source instance.
- Fetch all responses from the source survey.
- Recreate the survey's structure in the target instance.
- Filter the responses based on your selection.
- Migrate all responses to the new survey in the target instance _sequentially_, which may take some time.

You'll see console logs indicating the progress of the migration.

**Important**: The script currently uses `limit=2000` when fetching responses (i.e., it only fetches up to 2,000 responses). For larger surveys, consider using the V2 API with pagination.

## Troubleshooting

**Getting a "Bad Request" error when migrating responses**  
This happened to me for some old surveys that had probably been created before certain features were added by Formbricks. The solution was to open the survey in the source instance (GUI) and save it again. This seems to update the survey structure to the latest format, allowing the migration script to work correctly.
