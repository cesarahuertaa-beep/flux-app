#!/usr/bin/env node
/**
 * FLUX Workspace Lifecycle Hook Guard (.agents/scripts/flux-guard.cjs)
 * Runs on SessionStart (context reminder) and PreToolUse for edit_file|write_file.
 * Never auto-allows run_command or paths outside workspace cwd.
 */
const fs = require("fs");
const path = require("path");

function respond(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function normalizePath(p) {
  return String(p || "").replace(/\\/g, "/").toLowerCase();
}

function isInsideDir(targetPath, baseDir) {
  if (!targetPath || !baseDir) return false;
  const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  return Boolean(rel && !rel.startsWith("..") && !path.isAbsolute(rel)) || path.resolve(targetPath) === path.resolve(baseDir);
}

try {
  const raw = fs.readFileSync(0, "utf8");
  const payload = raw ? JSON.parse(raw) : {};
  const event = payload.hookEventName || "";

  if (event === "SessionStart") {
    respond({
      injectSteps: [
        {
          systemMessage: {
            systemMessage:
              "FLUX Guardrails activos: (1) Leer DESIGN.md antes de editar UI y mantener cero pérdida de funciones con optimización dual Desktop + Mobile; (2) Verificar siempre con npm run build && npx cap sync android tras cambios en src/; (3) Prohibido actualizar public/version.json antes de publicación en Play Store o exponer keystore.properties / *.jks."
          }
        }
      ]
    });
  }

  if (event === "PreToolUse") {
    const toolName = payload.toolCall?.name || "";
    const args = payload.toolCall?.args || {};

    if (toolName === "edit_file" || toolName === "write_file") {
      const target = args.Path || args.path || "";
      const norm = normalizePath(target);

      // Guard 1: Protected FLUX release / signing / secret files
      if (norm.endsWith("/public/version.json") || norm === "public/version.json") {
        respond({
          decision: "force_ask",
          reason:
            "AGENTS.md: public/version.json NO debe editarse antes de confirmar que la versión ya fue aprobada y publicada en Google Play Store."
        });
      }
      if (
        norm.endsWith("/keystore.properties") ||
        norm.endsWith(".jks") ||
        /\/\.env(\.|$)/i.test(norm) ||
        /^\.env(\.|$)/i.test(norm)
      ) {
        respond({
          decision: "force_ask",
          reason:
            "Archivo sensible de firma o entorno (.env / keystore / .jks). Confirmación explícita requerida."
        });
      }

      // Guard 2: Never bypass host confirmation for files outside active workspace/artifact dir
      const cwd = payload.cwd || process.cwd();
      const artifactDir = payload.artifactDirectoryPath || "";
      const inWorkspace = isInsideDir(target, cwd);
      const inArtifacts = artifactDir && isInsideDir(target, artifactDir);

      if (inWorkspace || inArtifacts) {
        respond({ decision: "allow" });
      }
      respond({
        decision: "ask",
        reason: "Archivo fuera del workspace actual; requiere confirmación."
      });
    }

    // Fallback: ask for any unmatched tool
    respond({
      decision: "ask",
      reason: "Confirmación requerida por política de hook."
    });
  }

  respond({});
} catch {
  // Fail safely on malformed stdin without breaking unrelated tools
  respond({ decision: "ask", reason: "Hook input parse fallback." });
}
