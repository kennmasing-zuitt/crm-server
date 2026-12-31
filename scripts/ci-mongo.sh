#!/usr/bin/env bash
# CI: a MongoDB 8 single-node replica set rs0 on 127.0.0.1:27017 (transactions need a replica
# set). The open-files limit is raised first (LESSONS section 2: mongod runs out of descriptors
# under the parallel test files with the runner default).
set -euo pipefail
ulimit -n 65536 || ulimit -n "$(ulimit -Hn)"
echo "open files: $(ulimit -n)"
docker run -d --name crm-mongo --ulimit nofile=65536:65536 -p 27017:27017 mongo:8.0 \
  --replSet rs0 --bind_ip_all >/dev/null
for _ in $(seq 1 60); do
  if docker exec crm-mongo mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec crm-mongo mongosh --quiet --eval \
  'try { rs.status().ok } catch (e) { rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] }).ok }'
for _ in $(seq 1 60); do
  if docker exec crm-mongo mongosh --quiet --eval 'db.hello().isWritablePrimary' | grep -q true; then
    echo "mongo rs0 primary ready"
    exit 0
  fi
  sleep 1
done
echo "mongo rs0 did not become primary" >&2
exit 1
