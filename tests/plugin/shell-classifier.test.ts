import { describe, expect, it } from "vitest";

import { classifyCommand, isDeployCommand } from "../../src/plugin/shell-classifier.js";

/**
 * The classifier is the deploy wall's decision. These cases are the ones the
 * old substring regex got wrong in both directions: composed deploys it
 * allowed, and read-only commands it refused.
 */
describe("shell command classification", () => {
  it.each([
    "docker compose up -d",
    "docker-compose up",
    "helm upgrade --install app chart",
    "helm install app chart",
    "pulumi up",
    "terraform apply -auto-approve",
    "kubectl apply -f k8s/",
    "kubectl create deployment web --image=app",
    "kubectl rollout restart deploy/web",
    "aws s3 sync dist/ s3://bucket --delete",
    "firebase deploy",
    "vercel deploy",
    "fly deploy",
    "npm publish",
    "pnpm publish",
    "docker push registry/app",
    "gh release create v1",
    "sudo docker compose up -d",
    "env CI=1 docker compose up -d",
    "timeout 30 docker compose up -d",
    "npm test && docker compose up -d",
    "echo hi; helm upgrade --install app chart",
    'bash -c "docker compose up"',
    "echo $(docker compose up)"
  ])("denies %s", (command) => {
    expect(isDeployCommand(command)).toBe(true);
    expect(classifyCommand(command).operation).toBe("deploy");
  });

  it.each([
    "rg deploy docs/",
    "grep migration src/app.ts",
    "cat docs/deploy.md",
    "sed -n '1,20p' docs/deploy.md",
    "git status",
    "git -C /repo status",
    "git log --oneline",
    "kubectl get pods",
    "helm list",
    "terraform plan",
    "pulumi preview",
    "echo deploy",
    "npm test",
    "docker compose ps"
  ])("does not deny %s", (command) => {
    expect(isDeployCommand(command)).toBe(false);
  });

  it("classifies the other approval categories", () => {
    expect(classifyCommand("git -C /repo commit -m change").operation).toBe("commit");
    expect(classifyCommand("git push origin main").operation).toBe("commit");
    expect(classifyCommand("rm src/old.ts").operation).toBe("delete-files");
    expect(classifyCommand("find . -delete").operation).toBe("delete-files");
    expect(classifyCommand("npm install left-pad").operation).toBe("dependency-install");
    expect(classifyCommand("pip install requests").operation).toBe("dependency-install");
    expect(classifyCommand("alembic upgrade head").operation).toBe("migration");
    expect(classifyCommand("sed -i s/a/b/ src/auth.ts").operation).toBe("edit-app-code");
    expect(classifyCommand("npx vitest run").operation).toBe("shell");
  });

  it("takes the most severe operation in a composed command", () => {
    expect(["delete-files", "commit"]).toContain(classifyCommand("rm src/old.ts && git commit -m x").operation);
    expect(classifyCommand("npm test || npm install left-pad").operation).toBe("dependency-install");
    expect(classifyCommand("git status | rg deploy").operation).toBe("read");
  });

  it("keeps quoted deploy text read-only", () => {
    expect(classifyCommand('echo "docker compose up"')).toMatchObject({ operation: "read" });
  });
});
