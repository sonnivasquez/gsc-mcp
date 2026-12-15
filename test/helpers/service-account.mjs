import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function withServiceAccountFiles(run) {
  const dir = mkdtempSync(join(tmpdir(), "gsc-mock-account-"));
  try {
    const files = ["first.json", "second"].map((name, index) => {
      const path = join(dir, name);
      writeFileSync(path, JSON.stringify({
        type: "service_account", client_email: `fixture${index}@example.test`,
        project_id: "test-project", private_key_id: "dummy-id",
        private_key: "-----BEGIN PRIVATE KEY-----\nfixture-only\n-----END PRIVATE KEY-----",
      }));
      return path;
    });
    return await run(...files);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
