import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const path = 'node_modules/@capacitor-community/admob/android/build.gradle';
if (!existsSync(path)) process.exit(0);

let gradle = readFileSync(path, 'utf8');
if (!gradle.includes("apply plugin: 'org.jetbrains.kotlin.android'")) {
  gradle = gradle.replace("apply plugin: 'com.android.library'", "apply plugin: 'com.android.library'\napply plugin: 'org.jetbrains.kotlin.android'");
  writeFileSync(path, gradle);
  console.log('Applied Kotlin Android plugin to Capacitor AdMob.');
}
