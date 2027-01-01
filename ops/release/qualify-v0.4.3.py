#!/usr/bin/env python3
"""Exact API Studio v0.4.3 hosted release gate. Only this marker branch, no product changes."""
import hashlib, json, os, pathlib, re, subprocess, sys, tempfile, time, urllib.parse, zipfile

REPO = "mehrdadbahrainy/api-studio"
OWNER = 2032026
REPO_ID = 1455866381
SOURCE = "4cafbd138f218f97e573e5a4c395564cf1d819cb"
TREE = "34666d4fc6994ccce290be7b727a8243d77719b6"
PARENTS = ["eada0f0ffa4cb1c17d45a0867ff13432f38d4fb5","6aab9f76e9197daa46ae0e63b165af626926e96a"]
RUN = 53166438647
VERSION = "0.4.3"
TAG = "v" + VERSION
TITLE = "API Studio " + TAG
BRANCH = "publication/qualified-v0.4.3"
WORKFLOW = ".github/workflows/publish-qualified-v0.4.3.yml"
SCRIPT = "ops/release/qualify-v0.4.3.py"
MARKER = "ops/release/marker-v0.4.3.json"
NAMES = ["API.Studio_0.4.3_x64_en-US.msi", "API.Studio_0.4.3_x64-setup.exe", "api-studio-cli-windows-x64.zip", "BUILD-INFO.json", "SHA256SUMS.txt"]
JOBS = ["Fresh install, unit tests, Angular build", "Real HTTP E2E in Chromium", "Production Chromium memory baseline", "Portable Rust storage (ubuntu-latest)", "Portable Rust storage (macos-latest)", "Fresh Windows desktop installer build", "Download installer and native acceptance (msi)", "Download installer and native acceptance (nsis)"]
ARTIFACT = "api-studio-windows-installers"
PACKAGE_ARTIFACT_ID = 18412244872
PACKAGE_DIGEST = "34056ba3febf72c1893eef05ca8b8a65c7183addda304d7b34db24a191eb7808"
PACKAGE_SIZE = 9749975
PACKAGE_BUILD_JOB = 164638443210
PACKAGE_ATTEMPT = 1
ORIGINAL_MSI_JOB = 164640972819
ORIGINAL_NSIS_JOB = 164640972829
RETRY_MSI_JOB = 164655102770
BUILD_TREE_DIGEST = "acfd224d81204fa7b028c25368cf1792489aaf8388759a7e378fe8ead8b5c35e"
PAYLOAD_DIGESTS = {"msi":"ce1547056f62853b2096a0763125a1a9fe9d77906e7030a58b654945dcd523ae","nsis":"c0e9e03b350cca1e801505482f1e304448efb563510f75c6e9727ef9fc58ff74"}
ORIGINAL_JOB_IDS = [164638443206,164638443249,164638443313,164638442921,164638443338,PACKAGE_BUILD_JOB,ORIGINAL_MSI_JOB,ORIGINAL_NSIS_JOB]
LATEST_JOB_IDS = [164655103997,164655140737,164655152906,164655157054,164655104338,164655139589,RETRY_MSI_JOB,164655104735]
NOTES = """# API Studio v0.4.3

- Send actual multipart files with repeated field names, text fields, and disabled rows; or send an entire file as raw binary data with an explicit Content-Type.
- Files are deliberately selected and bounded. The chosen file and its path/bytes are never stored in saved requests, backups or portable project exports. Re-select files after restart or when the target changes. Uploads use verified HTTPS certificates and do not follow redirects.
- Saved scenarios use the selected session attachments; portable projects offer separate reviewed per-run selection. The CLI binds files explicitly to selected scenario IDs under a specified project-relative fixture directory with path and size checks.
- cURL and Postman import supported file references as empty slots without reading or retaining file paths. Copy as cURL refuses active file-upload requests, rather than silently dropping attachments or exposing paths.
- Preserves old text-only request formats, secure defaults, and existing project review features.

[English and Persian guide](https://github.com/mehrdadbahrainy/api-studio/blob/main/docs/v0.4.3-file-uploads.md). [Exact-source CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647).

The Windows x64 MSI/NSIS installers and standalone CLI are unsigned. Verify SHA256SUMS.txt and back up your workspace before upgrading. All eight final exact-main CI results, including both actual installed Windows package validators, passed. The initial MSI attempt passed the actual upload test, then failed the existing oversize-workspace snapshot assertion; an exact MSI-only retry passed on the unchanged attempt-1 installer artifact. The earlier timing-sensitive test setup assertion remains documented in [issue #44](https://github.com/mehrdadbahrainy/api-studio/issues/44). Separate owner/personal-profile QA and issue #33 remain independent. MCP v0.5.0 remains planned.
"""
class Refused(RuntimeError): pass
def require(ok, msg):
    if not ok: raise Refused(msg)
def cmd(*args, **kw):
    return subprocess.run(list(args), check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kw).stdout
def git(*args):
    return cmd("git",*args,timeout=60).decode("utf-8").strip()
def get(path, missing=False):
    p = subprocess.run(["gh","api",path],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60)
    if p.returncode:
        if missing and re.search(rb"\bHTTP 404\b",p.stderr): return None
        raise Refused("GitHub GET failed")
    return json.loads(p.stdout)
def pages(path):
    raw=cmd("gh","api","--paginate","--slurp",path,timeout=90)
    groups=json.loads(raw)
    require(isinstance(groups,list) and all(isinstance(g,list) for g in groups),"invalid paginated releases")
    return [r for g in groups for r in g]
def sha_file(p):
    h=hashlib.sha256()
    with pathlib.Path(p).open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""): h.update(chunk)
    return h.hexdigest()
def marker(m, phase):
    require(set(m)=={"version","source","tree","run","artifact_id","artifact_sha256","phase","draft_id"},"marker fields")
    require(m["version"]==VERSION and m["source"]==SOURCE and m["tree"]==TREE and type(m["run"]) is int and m["run"]==RUN,"marker scope")
    require(m["phase"]==phase and phase in ("verify","stage","publish"),"unexpected phase")
    require(m["artifact_id"]==PACKAGE_ARTIFACT_ID and m["artifact_sha256"]==PACKAGE_DIGEST,"bad artifact pin")
    require(type(m["draft_id"]) is int and (m["draft_id"]>0 if phase=="publish" else m["draft_id"]==0),"bad draft ID")
    return m
def main():
    require(get(f"repos/{REPO}/git/ref/heads/main")["object"]["sha"]==SOURCE,"main advanced")
    c=get(f"repos/{REPO}/git/commits/{SOURCE}")
    require(c["tree"]["sha"]==TREE and [p["sha"] for p in c["parents"]]==PARENTS,"wrong source tree/parents")
    pr=get(f"repos/{REPO}/pulls/43")
    require(pr["merged"] and pr["merge_commit_sha"]==SOURCE and pr["base"]["ref"]=="main" and pr["head"]["sha"]==PARENTS[1],"wrong approved PR")
    v=json.loads(git("show",SOURCE+":package.json"))
    require(v["version"]==VERSION,"wrong version")
def job_log(job_id):
    require(type(job_id) is int and job_id>0,"invalid job id")
    limit=32*1024*1024
    with tempfile.TemporaryFile() as output:
        p=subprocess.run(["gh","api","--allow-escape-sequences",f"repos/{REPO}/actions/jobs/{job_id}/logs"],stdout=output,stderr=subprocess.DEVNULL,timeout=60)
        require(p.returncode==0 and 0<output.tell()<=limit,"job log retrieval/size invalid")
        output.seek(0)
        data=output.read(limit+1)
        require(0<len(data)<=limit,"job log invalid")
        return data
def proven_draft(data,id):
    require(type(id) is int and id>0,"invalid draft id")
    hits=re.findall(rb"(?m)^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z PASS exact complete draft left unpublished, numeric release ID ([1-9][0-9]*)\r?$",data)
    require(hits==[str(id).encode("ascii")],"prior stage numeric draft proof mismatch")
def history(m):
    event=json.loads(pathlib.Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    require(os.environ["GITHUB_EVENT_NAME"]=="push" and os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/"+BRANCH,"unexpected repo/event")
    require(event["repository"]["id"]==REPO_ID and event["repository"]["owner"]["id"]==OWNER and event["sender"]["id"]==OWNER and os.environ["GITHUB_ACTOR_ID"]==str(OWNER) and os.environ["GITHUB_ACTOR"]=="mehrdadbahrainy" and os.environ["GITHUB_TRIGGERING_ACTOR"]=="mehrdadbahrainy","unexpected owner")
    require(os.environ["GITHUB_RUN_ATTEMPT"]=="1","marker rerun not supported")
    head=os.environ["GITHUB_SHA"]
    require(head==git("rev-parse","HEAD") and head==event["after"] and get(f"repos/{REPO}/git/ref/heads/{BRANCH}")["object"]["sha"]==head,"marker head mismatch")
    parents=git("show","-s","--format=%P",head).split()
    require(len(parents)==1,"marker needs sole parent")
    prev=parents[0]
    changes=git("diff","--name-status",prev,head).splitlines()
    if m["phase"]=="verify":
        require(prev==SOURCE and set(changes)=={"A\t"+WORKFLOW,"A\t"+SCRIPT,"A\t"+MARKER},"initial marker parent/diff")
        return
    require(event["before"]==prev and changes==["M\t"+MARKER],"append-only marker change")
    old=json.loads(git("show",prev+":"+MARKER))
    prev_phase={"stage":"verify","publish":"stage"}[m["phase"]]
    marker(old,prev_phase)
    require({k:v for k,v in m.items() if k not in ("phase","draft_id")}=={k:v for k,v in old.items() if k not in ("phase","draft_id")},"marker inputs changed")
    for path in (WORKFLOW,SCRIPT):
        require(git("rev-parse",head+":"+path)==git("rev-parse",prev+":"+path),"marker verifier changed")
    runs=get(f"repos/{REPO}/actions/runs?head_sha={prev}&event=push&per_page=100")["workflow_runs"]
    matches=[r for r in runs if r["path"]==WORKFLOW and r["head_sha"]==prev and r["head_branch"]==BRANCH and r["event"]=="push" and r["head_repository"]["id"]==REPO_ID]
    require(len(matches)==1,"ambiguous prior marker run")
    r=matches[0]
    require(r["status"]=="completed" and r["conclusion"]=="success" and r["run_attempt"]==1 and r["actor"]["id"]==OWNER and r["triggering_actor"]["id"]==OWNER,"prior marker did not pass")
    prev_jobs=get(f"repos/{REPO}/actions/runs/{r['id']}/jobs?filter=latest&per_page=100")["jobs"]
    needed="verify" if prev_phase=="verify" else "stage-or-publish"
    passed=[j for j in prev_jobs if j["name"]==needed and j["conclusion"]=="success"]
    require(len(passed)==1,"prior phase job not passed")
    if m["phase"]=="publish": proven_draft(job_log(passed[0]["id"]),m["draft_id"])
def qualify_jobs(run, jobs):
    require(run["id"]==RUN and run["head_sha"]==SOURCE and run["head_branch"]=="main" and run["head_repository"]["id"]==REPO_ID and run["event"]=="push" and run["path"]==".github/workflows/validate.yml" and run["status"]=="completed" and run["conclusion"]=="success" and run["run_attempt"]==2,"main CI not exact/pass on the single retry")
    latest=dict(zip(JOBS,LATEST_JOB_IDS))
    require(len(jobs)==len(JOBS) and sorted(j["name"] for j in jobs)==sorted(JOBS) and all(j["status"]=="completed" and j["conclusion"]=="success" and j["id"]==latest[j["name"]] and j["run_attempt"]==2 for j in jobs),"not all eight exact latest jobs passed")
    # GitHub's latest endpoint represents reused successful jobs with attempt 2
    # IDs. The unchanged artifact was actually built on attempt 1. Bind the
    # original successful build, exact prior failure and the single MSI retry;
    # do not mistake synthetic latest job metadata for new packaging.
    old_run=get(f"repos/{REPO}/actions/runs/{RUN}/attempts/1")
    require(old_run["id"]==RUN and old_run["head_sha"]==SOURCE and old_run["head_branch"]=="main" and old_run["event"]=="push" and old_run["path"]==".github/workflows/validate.yml" and old_run["status"]=="completed" and old_run["conclusion"]=="failure" and old_run["run_attempt"]==1,"wrong original exact attempt")
    old_data=get(f"repos/{REPO}/actions/runs/{RUN}/attempts/1/jobs?per_page=100")
    require(old_data["total_count"]==len(JOBS),"wrong original job count")
    original=dict(zip(JOBS,ORIGINAL_JOB_IDS))
    old_jobs=old_data["jobs"]
    require(len(old_jobs)==len(JOBS) and sorted(j["name"] for j in old_jobs)==sorted(JOBS) and all(j["run_attempt"]==1 and j["id"]==original[j["name"]] and j["status"]=="completed" and j["conclusion"]==("failure" if j["id"]==ORIGINAL_MSI_JOB else "success") for j in old_jobs),"original attempt did not have exactly one MSI failure and seven successful jobs")
    build=job_log(PACKAGE_BUILD_JOB)
    require(f"Artifact ID {PACKAGE_ARTIFACT_ID}".encode() in build and f"msi payload SHA256={PAYLOAD_DIGESTS['msi']}".encode() in build and f"nsis payload SHA256={PAYLOAD_DIGESTS['nsis']}".encode() in build and f"build-tree SHA256={BUILD_TREE_DIGEST}".encode() in build,"missing exact original package build proof")
    upload=b"PASS: installed WebView2 binary/multipart uploads, exact bytes, limits, reload privacy and redirect protection"
    integrity=b"PASS: oversize request body rejected before native DPAPI write; previous workspace retained and valid edit can retry"
    failed=job_log(ORIGINAL_MSI_JOB)
    require(upload in failed and b"Error: Oversize edit replaced the valid native workspace" in failed,"first MSI failure did not match reviewed timing-sensitive test assertion")
    for kind,job_id in (("nsis",ORIGINAL_NSIS_JOB),("msi",RETRY_MSI_JOB)):
        log=job_log(job_id)
        require(f"PASS: {kind} installed application matches independently extracted package payload SHA256={PAYLOAD_DIGESTS[kind]}".encode() in log and upload in log and integrity in log,"missing exact installed package identity, upload or field-integrity proof")
    print("PASS original attempt-1 build and unchanged package identity; exact single MSI retry and all eight latest jobs passed")
    return PACKAGE_ATTEMPT
def artifact(m):
    run=get(f"repos/{REPO}/actions/runs/{RUN}")
    q=get(f"repos/{REPO}/actions/runs/{RUN}/jobs?filter=latest&per_page=100")
    require(q["total_count"]==len(JOBS),"unexpected job count")
    attempt=qualify_jobs(run,q["jobs"])
    data=get(f"repos/{REPO}/actions/runs/{RUN}/artifacts?name={ARTIFACT}&per_page=100")
    items=data["artifacts"]
    require(data["total_count"]==1 and len(items)==1 and items[0]["name"]==ARTIFACT,"ambiguous installer artifact")
    a=items[0]
    require(a["id"]==m["artifact_id"] and a["digest"]=="sha256:"+m["artifact_sha256"] and not a["expired"] and a["size_in_bytes"]==PACKAGE_SIZE,"artifact pin/size mismatch")
    require(a["workflow_run"]["id"]==RUN and a["workflow_run"]["head_sha"]==SOURCE,"artifact run/source mismatch")
    return a,attempt
def check_manifest(directory, attempt):
    require(set(p.name for p in directory.iterdir())==set(NAMES) and all(p.is_file() for p in directory.iterdir()),"wrong artifact files")
    info=json.loads((directory/"BUILD-INFO.json").read_text(encoding="utf-8-sig"))
    require(info["schemaVersion"]==2 and info["version"]==VERSION and info["commit"]==SOURCE and str(info["runId"])==str(RUN) and str(info["runAttempt"])==str(attempt),"build manifest identity mismatch")
    require(info["buildTreeExecutableSha256"]==BUILD_TREE_DIGEST,"bad build tree digest")
    for kind,name in zip(("msi","nsis"),NAMES[:2]):
        p=info["payloads"][kind]
        require(p["installer"]==name and p["productVersion"]==VERSION and p["fileVersion"]==VERSION and p["executableSha256"]==PAYLOAD_DIGESTS[kind] and type(p["sizeBytes"]) is int and p["sizeBytes"]>0,"invalid installed payload provenance")
        require(p["signatureStatus"]=="NotSigned","unexpected executable signature state")
    lines=(directory/"SHA256SUMS.txt").read_text(encoding="utf-8-sig").splitlines()
    require(len(lines)==3,"wrong checksum count")
    found={}
    for l in lines:
        match=re.fullmatch(r"([a-f0-9]{64})  (.+)",l)
        require(match and match[2] in NAMES[:3] and match[2] not in found,"invalid/duplicate checksum")
        found[match[2]]=match[1]
    require(set(found)==set(NAMES[:3]) and all(sha_file(directory/n)==h for n,h in found.items()),"package checksum mismatch")
    return {n:{"sha256":sha_file(directory/n),"size":(directory/n).stat().st_size} for n in NAMES}
def extract_zip(z, dest):
    with zipfile.ZipFile(z) as f:
        entries=f.infolist()
        require(len(entries)==5 and set(i.filename for i in entries)==set(NAMES),"unexpected ZIP paths")
        require(all(not i.is_dir() and 0<i.file_size<=300*1024*1024 and (i.external_attr>>16 & 0o170000)!=0o120000 for i in entries),"unsafe ZIP member")
        for i in entries:
            with f.open(i) as s, (dest/i.filename).open("xb") as out:
                while chunk:=s.read(1024*1024): out.write(chunk)
def download(a, attempt, dest):
    z=dest.parent/"artifact.zip"
    p=subprocess.run(["curl","--fail","--silent","--show-error","--location","--max-time","180","--max-filesize",str(500*1024*1024),"--header","Authorization: Bearer "+os.environ["GH_TOKEN"],"--header","Accept: application/vnd.github+json","--output",str(z),f"https://api.github.com/repos/{REPO}/actions/artifacts/{a['id']}/zip"],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    require(p.returncode==0 and z.is_file() and z.stat().st_size==a["size_in_bytes"] and "sha256:"+sha_file(z)==a["digest"],"archive download digest mismatch")
    dest.mkdir()
    extract_zip(z,dest)
    return check_manifest(dest,attempt)
def matches():
    return [r for r in pages(f"repos/{REPO}/releases?per_page=100") if r["tag_name"]==TAG]
def tag_absent():
    require(get(f"repos/{REPO}/git/ref/tags/{TAG}",missing=True) is None,"existing tag; refused")
def empty_target():
    require(not matches(),"existing release/draft; refused")
    tag_absent()
def validate_release(r, id, draft):
    require(r["id"]==id and r["tag_name"]==TAG and r["target_commitish"]==SOURCE and r["name"]==TITLE and r["body"]==NOTES and r["draft"] is draft and r["prerelease"] is False,"wrong release metadata")
    require((r["published_at"] is None)==draft,"wrong publication timestamp")
def unique(id):
    deadline=time.monotonic()+30
    while True:
        m=matches()
        if len(m)==1 and m[0]["id"]==id: return
        require(not m,"duplicate/wrong release")
        require(time.monotonic()<deadline,"draft not visible in list")
        time.sleep(2)
def release(id,draft):
    main()
    unique(id)
    r=get(f"repos/{REPO}/releases/{id}")
    validate_release(r,id,draft)
    if draft: tag_absent()
    return r
def validate_assets(r, hashes):
    a=r["assets"]
    require(len(a)==5 and set(x["name"] for x in a)==set(NAMES),"wrong release assets")
    require(all(x["state"]=="uploaded" and x["size"]==hashes[x["name"]]["size"] and x["digest"]=="sha256:"+hashes[x["name"]]["sha256"] for x in a),"asset bytes/metadata mismatch")
def await_assets(id,draft,hashes):
    deadline=time.monotonic()+35
    while True:
        r=release(id,draft)
        a=r["assets"]
        names=[x["name"] for x in a]
        require(len(names)==len(set(names)) and set(names)<=set(NAMES),"unexpected asset name")
        for x in a:
            if x["state"]=="uploaded" and x.get("digest"):
                require(x["size"]==hashes[x["name"]]["size"] and x["digest"]=="sha256:"+hashes[x["name"]]["sha256"],"uploaded asset mismatch")
        if len(a)==5 and all(x["state"]=="uploaded" and x.get("digest") for x in a):
            validate_assets(r,hashes)
            return
        require(time.monotonic()<deadline,"asset metadata did not settle")
        time.sleep(2)
def download_assets(dest, hashes):
    dest.mkdir()
    cmd("gh","release","download",TAG,"--repo",REPO,"--dir",str(dest),timeout=180)
    require(set(p.name for p in dest.iterdir())==set(NAMES),"downloaded file set mismatch")
    require(all(p.is_file() and p.stat().st_size==hashes[p.name]["size"] and sha_file(p)==hashes[p.name]["sha256"] for p in dest.iterdir()),"downloaded asset digest mismatch")
def mutate(path,method,payload,mode,dir):
    require(mode in ("stage","publish") and ((mode=="stage" and method=="POST" and path==f"repos/{REPO}/releases") or (mode=="publish" and method=="PATCH" and re.fullmatch(rf"repos/{REPO}/releases/[1-9][0-9]*",path))),"mutation refused")
    data=dir/"api-payload.json"
    data.write_text(json.dumps(payload),encoding="utf-8")
    return json.loads(cmd("gh","api","-X",method,path,"--input",str(data),timeout=90))
def stage(hashes, src, tmp):
    main()
    empty_target()
    payload={"tag_name":TAG,"target_commitish":SOURCE,"name":TITLE,"body":NOTES,"draft":True,"prerelease":False}
    r=mutate(f"repos/{REPO}/releases","POST",payload,"stage",tmp)
    id=r["id"]
    require(type(id) is int and id>0,"draft id missing")
    validate_release(r,id,True)
    require(not release(id,True)["assets"],"draft not empty")
    cmd("gh","release","upload",TAG,*[str(src/n) for n in NAMES],"--repo",REPO,timeout=180)
    await_assets(id,True,hashes)
    download_assets(tmp/"staged",hashes)
    validate_assets(release(id,True),hashes)
    print(f"PASS exact complete draft left unpublished, numeric release ID {id}")
def publish(id, hashes,tmp):
    validate_assets(release(id,True),hashes)
    download_assets(tmp/"before",hashes)
    validate_assets(release(id,True),hashes)
    r=mutate(f"repos/{REPO}/releases/{id}","PATCH",{"draft":False,"make_latest":"true"},"publish",tmp)
    validate_release(r,id,False)
    validate_assets(release(id,False),hashes)
    require(get(f"repos/{REPO}/releases/latest")["id"]==id,"not latest")
    require(get(f"repos/{REPO}/git/ref/tags/{TAG}")["object"]["sha"]==SOURCE,"tag target mismatch")
    download_assets(tmp/"public",hashes)
    validate_assets(release(id,False),hashes)
    print(f"PASS published exact verified release https://github.com/{REPO}/releases/tag/{TAG}")
def run(phase):
    m=marker(json.loads(pathlib.Path(MARKER).read_text()),phase)
    history(m)
    main()
    a,attempt=artifact(m)
    with tempfile.TemporaryDirectory() as d:
        tmp=pathlib.Path(d)
        src=tmp/"source"
        hashes=download(a,attempt,src)
        print("PASS exact main job set, artifact ZIP and manifest; all five source assets verified")
        if phase=="verify":
            empty_target()
            print("PASS read-only qualified release; no mutation")
        elif phase=="stage": stage(hashes,src,tmp)
        elif phase=="publish": publish(m["draft_id"],hashes,tmp)
    print("PASS exact release marker phase "+phase)
if __name__=="__main__":
    try: run(sys.argv[1])
    except Refused as e:
        print("Refused: "+str(e),file=sys.stderr);sys.exit(1)
    except (OSError,ValueError,KeyError,TypeError,subprocess.SubprocessError) as e:
        print("Unexpected validation failure: "+type(e).__name__,file=sys.stderr);sys.exit(1)
