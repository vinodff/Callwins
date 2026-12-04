import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";

export function prepareDatabaseFile(path:string):void {
  mkdirSync(dirname(path),{recursive:true,mode:0o700});
  closeSync(openSync(path,"a",0o600));
}
