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
    "echo $(docker compose up)",
    "docker compose -f docker-compose.yml up -d",
    "docker compose --profile prod up",
    "docker stack deploy -c docker-compose.yml app",
    "docker service update --image app:2 app",
    "kubectl set image deployment/app app=img",
    "kubectl scale deployment app --replicas=3",
    "npx vercel --prod",
    "pnpm dlx wrangler deploy",
    "xargs docker compose up",
    "timeout -s KILL 5 docker compose up",
    'eval "docker compose up -d"',
    "npm run deploy",
    "pnpm run deploy:prod",
    "yarn run publish",
    "make deploy",
    "just deploy",
    "bash scripts/deploy-prod.sh",
    "node scripts/deploy.js",
    "./scripts/deploy.sh",
    "./scripts/deploy-prod.sh",
    "aws cloudformation deploy --stack-name app",
    "aws ecs update-service --cluster c --service s",
    "find . -name x -exec docker compose up ;"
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
    "git log --grep=deploy",
    "kubectl get pods",
    "helm list",
    "helm template app chart",
    "terraform plan",
    "pulumi preview",
    "echo deploy",
    "npm test",
    "npm run build",
    "docker compose ps",
    "docker ps",
    "cat deploy.md"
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

  it("classifies read-only inspection by its read operation", () => {
    expect(classifyCommand("docker compose ps").operation).toBe("read");
    expect(classifyCommand("docker ps").operation).toBe("read");
    expect(classifyCommand("kubectl get pods").operation).toBe("read");
    expect(classifyCommand("helm template app chart").operation).toBe("read");
    expect(classifyCommand("terraform plan").operation).toBe("read");
    expect(classifyCommand("pulumi preview").operation).toBe("read");
    expect(classifyCommand("git log --grep=deploy").operation).toBe("read");
  });

  it("keeps builds and tests out of the deploy class", () => {
    expect(classifyCommand("npm test").operation).toBe("shell");
    expect(classifyCommand("npm run build").operation).toBe("shell");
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
