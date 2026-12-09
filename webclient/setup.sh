#!/bin/bash
# Installs the example on a CIB seven Run 3.0.0 with the webclient, over the Run's REST API:
#   webclient/setup.sh <engine-rest URL> [claims system URL]
#   example: webclient/setup.sh http://127.0.0.1:8080/engine-rest http://127.0.0.1:8412/api/claims-system
# 1. One deployment: the models of diagrams/, the control center (webclient/control-center.bpmn), the embedded forms
#    (target/forms, built by `mvn package`) and the sample photos of the customer's phone (fixtures/).
# 2. Two users besides the administrator demo: customer, who uploads photos, reads her letter and reports a claim
#    (group customers); handler, the claims handler, who decides (group handlers). Passwords CUSTOMER_PASSWORD
#    and HANDLER_PASSWORD, default "demo" (your own machine only; user and group ids are letters and digits only). A task is
#    worked on only by its candidate group, so the customer never decides. To keep the example small, customer stands
#    in for the app of every customer and can read every claim. The Run must check authorizations, see docs/webclient.md.
# 3. One task filter per user: "My claims" (customer) and "Claims to decide" (handler); demo sees all tasks.
# 4. One control center, the administrator's task, with the address of the claims system for its list of new claims.
# Running it again brings groups, permissions and filters to this state; an existing user keeps its password. It
# calls the REST API as ENGINE_USER / ENGINE_PASSWORD (default demo / demo); no password ever goes on a command line.
# Nothing here holds a model key: the Run has its own (OPENAI_* environment variables).
set -eu
E=${1:?engine-rest URL, e.g. http://127.0.0.1:8080/engine-rest}; E=${E%/}
CLAIMS=${2:-http://127.0.0.1:8412/api/claims-system}
DIR=$(cd "$(dirname "$0")/.." && pwd)
FORMS=$DIR/target/forms
# curl reads the credentials from a config on a file descriptor, never from its command line (visible in ps)
quote() { local v=${1//\\/\\\\}; printf '%s' "${v//\"/\\\"}"; }
rest() { curl -sS -f -K <(printf 'user = "%s:%s"\n' "$(quote "${ENGINE_USER:-demo}")" "$(quote "${ENGINE_PASSWORD:-demo}")") "$@"; }
post() { rest -o /dev/null -H 'Content-Type: application/json' -d "$2" "$E$1"; }
json() { local code=$1; shift; python3 -I -c "import json,sys; d=json.load(sys.stdin); print($code)" "$@"; }
for f in control-center decide-case request-photos my-claim report-claim; do
  [ -f "$FORMS/$f.html" ] || { echo "the forms are not built: run 'mvn package' first"; exit 1; }
done

# 1. one deployment: models, forms, sample photos (a form is found in the deployment of its process)
args=()
for f in "$DIR"/diagrams/*.bpmn "$DIR"/diagrams/*.dmn "$DIR"/webclient/control-center.bpmn; do
  args+=(-F "$(basename "$f")=@$f;filename=$(basename "$f")")
done
for f in "$FORMS"/*.html; do args+=(-F "forms/$(basename "$f")=@$f;filename=forms/$(basename "$f");type=text/html"); done
for f in s42-overview.jpg s42-overview-edited.jpg s42-overview-blurred.jpg s42-detail.jpg s43-photo1-overview.jpg s43-photo2-detail.jpg s43-photo3-rear-plate.jpg; do
  args+=(-F "forms/samples/$f=@$DIR/fixtures/$f;filename=forms/samples/$f;type=image/jpeg")
done
rest -F deployment-name=agentic-claims-example -F enable-duplicate-filtering=true "${args[@]}" "$E/deployment/create" \
  | json "'deployed: ' + (', '.join(sorted(v['key'] for v in (d.get('deployedProcessDefinitions') or {}).values())) or 'nothing new, the same models and forms are there')"

# 2. the users, their groups and what each may do
user() { # id first last password group
  if [ "$(rest "$E/user/count?id=$1" | json "d['count']")" = 0 ]; then
    # the password goes to python in its environment and to curl on stdin, never on a command line
    PASSWORD=$4 python3 -I -c 'import json,os,sys; print(json.dumps({"profile":{"id":sys.argv[1],"firstName":sys.argv[2],"lastName":sys.argv[3]},"credentials":{"password":os.environ["PASSWORD"]}}))' "$1" "$2" "$3" \
      | rest -o /dev/null -H 'Content-Type: application/json' -d @- "$E/user/create"
  fi
  if [ "$(rest "$E/group/count?id=$5" | json "d['count']")" = 0 ]; then
    post /group/create "{\"id\":\"$5\",\"name\":\"$5\",\"type\":\"WORKFLOW\"}"
  fi
  if [ "$(rest "$E/user/count?id=$1&memberOfGroup=$5" | json "d['count']")" = 0 ]; then
    rest -o /dev/null -X PUT "$E/group/$5/members/$1"
  fi
}
grant() { # user resourceType resourceId permissions (comma-separated); type 0 application, 1 user, 5 filter,
          # 6 process definition, 8 process instance, 9 deployment; an existing grant gets exactly these permissions
  local body id
  body="{\"type\":1,\"userId\":\"$1\",\"resourceType\":$2,\"resourceId\":\"$3\",\"permissions\":[\"${4//,/\",\"}\"]}"
  id=$(rest "$E/authorization?userIdIn=$1&resourceType=$2&resourceId=$3" | json "d[0]['id'] if d else ''")
  if [ -n "$id" ]; then rest -o /dev/null -X PUT -H 'Content-Type: application/json' -d "$body" "$E/authorization/$id"
  else post /authorization/create "$body"; fi
}
user customer Erika "Musterfrau (customer)" "${CUSTOMER_PASSWORD:-demo}" customers
user handler Claims handler "${HANDLER_PASSWORD:-demo}" handlers
for u in customer handler; do
  grant "$u" 0 tasklist ACCESS                                  # the tasklist of the webclient
  grant "$u" 1 "$u" READ                                        # the sign-in reads the user's own profile
  grant "$u" 6 claim-handling READ,READ_INSTANCE,READ_HISTORY   # the forms read where the claim stands
done
grant customer 6 my-claim READ,READ_INSTANCE,READ_HISTORY
grant customer 6 claim-report READ,CREATE_INSTANCE              # report a claim with "Start process"
grant customer 8 '*' CREATE
grant customer 6 claims-control-center READ,READ_INSTANCE       # the report form takes the claims system from it
grant customer 9 '*' READ                                       # the sample photos of her phone are in the deployment
# Tasks need no grant: the engine lets the candidate group of a task read and complete it

# 3. one task filter per user, by task (an existing one keeps its id, the webclient may have it open)
filter() { # owner name task keys
  local body id
  body=$(python3 -I -c 'import json,sys; print(json.dumps({"resourceType":"Task","name":sys.argv[2],"owner":sys.argv[1],"query":{"taskDefinitionKeyIn":sys.argv[3].split(",")},"properties":{"priority":1,"refresh":True}}))' "$1" "$2" "$3")
  id=$(rest "$E/filter?owner=$1&resourceType=Task" | json "next((f['id'] for f in d if f['name'] == sys.argv[1]), '')" "$2")
  if [ -n "$id" ]; then rest -o /dev/null -X PUT -H 'Content-Type: application/json' -d "$body" "$E/filter/$id"
  else id=$(rest -H 'Content-Type: application/json' -d "$body" "$E/filter/create" | json "d['id']"); fi
  grant "$1" 5 "$id" READ                                       # the owner needs READ on its own filter
}
filter customer "My claims" requestPhotos,myClaim
filter handler "Claims to decide" decideCase,decideCaseAfterAgent

# 4. one control center on the newest version (an older one would show the older form), the task of demo
latest=$(rest "$E/process-definition/key/claims-control-center" | json "d['id']")
for p in $(rest "$E/process-instance?processDefinitionKey=claims-control-center" | json "' '.join(x['id'] for x in d if x['definitionId'] != sys.argv[1])" "$latest"); do
  rest -o /dev/null -X DELETE "$E/process-instance/$p"
done
if [ "$(rest "$E/process-instance/count?processDefinitionKey=claims-control-center" | json "d['count']")" = 0 ]; then
  post /process-definition/key/claims-control-center/start \
    "$(python3 -I -c 'import json,sys; print(json.dumps({"variables":{"claimsSystemUrl":{"value":sys.argv[1],"type":"String"}}}))' "$CLAIMS")"
fi

echo "ready: sign in to the webclient as demo (the control center), handler or customer"
