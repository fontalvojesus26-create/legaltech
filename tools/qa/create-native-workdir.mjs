import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareStagingSchema} from './staging-schema.mjs';

export async function createNativeWorkspace() {
  const steps = await prepareStagingSchema();
  const workspace = await mkdtemp(join(tmpdir(),'777-legaltech-qa-'));
  try {
    const folder=join(workspace,'supabase');
    await mkdir(join(folder,'migrations'),{recursive:true,mode:0o700});
    const config=[
      'project_id = "legaltech-qa-native"',
      '[experimental]', 'stack = true',
      '[db]', 'major_version = 17',
      '[auth]', 'enable_signup = false',
      '[db.seed]', 'enabled = false', '',
    ].join('\n');
    await writeFile(join(folder,'config.toml'), config, {mode:0o600});
    for(const {name,sql} of steps) {
      await writeFile(join(folder,'migrations',name),sql,{mode:0o600});
    }
    return workspace;
  } catch(error) {
    await rm(workspace,{force:true,recursive:true});
    throw error;
  }
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  console.log(await createNativeWorkspace());
}
