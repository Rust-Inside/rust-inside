#!/usr/bin/env bash
set -euo pipefail
output="${1:?Pass the destination jar path}"
curl --fail --silent --show-error --location --retry 3 -o "$output" \
  https://repo.maven.apache.org/maven2/org/openapitools/openapi-generator-cli/7.16.0/openapi-generator-cli-7.16.0.jar
echo "6999b18cece5b58f5d5b246fef5a43bdf61239491c4f0ed6513214e0f6e8464b  $output" | shasum -a 256 -c -
