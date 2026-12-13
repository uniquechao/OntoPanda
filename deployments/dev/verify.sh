#!/bin/sh
set -eu
cd /tmp
cp /checks/browser.cjs /tmp/browser.cjs
node browser.cjs
