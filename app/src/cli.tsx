import { writeStdout } from "@/utils/otherApi";
import { CliMatches } from "@tauri-apps/plugin-cli";

export async function runCli(matches: CliMatches) {
  if (matches.args.help?.occurrences > 0) {
    writeStdout(cliHelpText);
    return;
  }
  if (matches.args.output?.occurrences > 0) {
    const outputPath = matches.args.output?.value as string;
    const outputFormat = outputPath.endsWith(".svg") || outputPath === "-" ? "svg" : "";
    if (outputFormat === "svg") {
      // const result = StageExportSvg.dumpStageToSVGString();
      // if (outputPath === "-") {
      //   writeStdout(result);
      // } else {
      //   await writeTextFile(outputPath, result);
      // }
    } else {
      throw new Error("Invalid output format. Only SVG format is supported.");
    }
  }
}
const cliHelpText = `
LabWeave: a whiteboard workspace for research.

Usage: LabWeave [file]

https://github.com/xw-Soleil/LabWeave

`;
