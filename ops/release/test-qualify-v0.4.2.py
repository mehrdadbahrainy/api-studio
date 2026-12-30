import importlib.util,json,pathlib,tempfile,unittest,zipfile,hashlib,copy
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('q','ops/release/qualify-v0.4.2.py')
q=importlib.util.module_from_spec(spec);spec.loader.exec_module(q)
class Contracts(unittest.TestCase):
    def marker(self):
        return dict(version=q.VERSION,source=q.SOURCE,tree=q.TREE,run=q.RUN,artifact_id=123,artifact_sha256='a'*64,phase='verify',draft_id=0)
    def test_exact_marker(self):
        q.marker(self.marker(),'verify')
    def test_wrong_version(self):
        self.reject_marker(version='0.4.3')
    def test_wrong_source(self):
        self.reject_marker(source='a'*40)
    def test_wrong_run(self):
        self.reject_marker(run=q.RUN+1)
    def test_wrong_tree(self):
        self.reject_marker(tree='a'*40)
    def test_bad_artifact(self):
        self.reject_marker(artifact_id=True)
    def test_bad_digest(self):
        self.reject_marker(artifact_sha256='x'*64)
    def test_wrong_draft_id(self):
        self.reject_marker(draft_id=42)
    def test_extra_field(self):
        self.reject_marker(other='x')
    def test_wrong_phase(self):
        self.reject_marker(phase='publish')
    def test_publish_numeric(self):
        m=self.marker();m.update(phase='publish',draft_id=42);q.marker(m,'publish')
        m["draft_id"]=0
        with self.assertRaises(q.Refused):q.marker(m,'publish')
    def reject_marker(self,**kwargs):
        m=self.marker();m.update(kwargs)
        with self.assertRaises(q.Refused):q.marker(m,'verify')
    def job_fixture(self):
        run=dict(id=q.RUN,head_sha=q.SOURCE,head_branch='main',head_repository=dict(id=q.REPO_ID),event='push',path='.github/workflows/validate.yml',status='completed',conclusion='success',run_attempt=1)
        jobs=[dict(name=n,status='completed',conclusion='success',run_attempt=1) for n in q.JOBS]
        return run,jobs
    def test_exact_jobs(self):
        run,jobs=self.job_fixture();self.assertEqual(q.qualify_jobs(run,jobs),1)
    def test_missing_job(self):
        run,jobs=self.job_fixture()
        with self.assertRaises(q.Refused):q.qualify_jobs(run,jobs[:-1])
    def test_duplicate_job(self):
        run,jobs=self.job_fixture();jobs[-1]=jobs[0]
        with self.assertRaises(q.Refused):q.qualify_jobs(run,jobs)
    def test_red_msis(self):
        run,jobs=self.job_fixture();jobs[6]["conclusion"]="failure"
        with self.assertRaises(q.Refused):q.qualify_jobs(run,jobs)
    def test_stale_native(self):
        run,jobs=self.job_fixture();run["run_attempt"]=2;jobs[5]["run_attempt"]=2
        with self.assertRaises(q.Refused):q.qualify_jobs(run,jobs)
    def test_wrong_main_event(self):
        run,jobs=self.job_fixture();run["event"]="pull_request"
        with self.assertRaises(q.Refused):q.qualify_jobs(run,jobs)
    def fixture(self,d):
        for name in q.NAMES[:3]:(d/name).write_bytes(name.encode())
        info=dict(schemaVersion=2,version=q.VERSION,commit=q.SOURCE,runId=str(q.RUN),runAttempt="1",buildTreeExecutableSha256='a'*64,payloads={kind:dict(installer=name,productVersion=q.VERSION,fileVersion=q.VERSION,executableSha256='b'*64,sizeBytes=1,signatureStatus='NotSigned') for kind,name in zip(("msi","nsis"),q.NAMES[:2])})
        (d/"BUILD-INFO.json").write_text(json.dumps(info))
        (d/"SHA256SUMS.txt").write_bytes((''.join(q.sha_file(d/n)+'  '+n+'\r\n' for n in q.NAMES[:3])).encode())
    def test_manifest(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=pathlib.Path(tmp);self.fixture(d);self.assertEqual(set(q.check_manifest(d,1)),set(q.NAMES))
    def test_manifest_corruption(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=pathlib.Path(tmp);self.fixture(d);(d/q.NAMES[1]).write_bytes(b'tampered')
            with self.assertRaises(q.Refused):q.check_manifest(d,1)
    def test_manifest_wrong_attempt(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=pathlib.Path(tmp);self.fixture(d)
            with self.assertRaises(q.Refused):q.check_manifest(d,2)
    def test_zip_extra(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=pathlib.Path(tmp);dest=d/"dest";dest.mkdir();z=d/"bad.zip"
            with zipfile.ZipFile(z,'w') as f:
                for n in q.NAMES+['../escape']:f.writestr(n,b'x')
            with self.assertRaises(q.Refused):q.extract_zip(z,dest)
            self.assertFalse((d/"escape").exists())
    def test_zip_exact(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=pathlib.Path(tmp);dest=d/"dest";dest.mkdir();z=d/"ok.zip"
            with zipfile.ZipFile(z,'w') as f:
                for n in q.NAMES:f.writestr(n,b'x')
            q.extract_zip(z,dest);self.assertEqual(set(p.name for p in dest.iterdir()),set(q.NAMES))
    def release(self):
        return dict(id=42,tag_name=q.TAG,target_commitish=q.SOURCE,name=q.TITLE,body=q.NOTES,draft=True,prerelease=False,published_at=None,assets=[])
    def test_release(self):q.validate_release(self.release(),42,True)
    def test_wrong_release(self):
        r=self.release();r["target_commitish"]='a'*40
        with self.assertRaises(q.Refused):q.validate_release(r,42,True)
    def test_wrong_id(self):
        with self.assertRaises(q.Refused):q.validate_release(self.release(),43,True)
    def test_wrong_notes(self):
        r=self.release();r["body"]='wrong'
        with self.assertRaises(q.Refused):q.validate_release(r,42,True)
    def test_missing_asset(self):
        with self.assertRaises(q.Refused):q.validate_assets(self.release(),{})
    def test_asset_digest(self):
        h={n:dict(sha256='a'*64,size=1) for n in q.NAMES};r=self.release()
        r["assets"]=[dict(name=n,digest='sha256:'+'a'*64,size=1,state='uploaded') for n in q.NAMES]
        q.validate_assets(r,h);r["assets"][0]["digest"]='sha256:'+'b'*64
        with self.assertRaises(q.Refused):q.validate_assets(r,h)
    def test_proven_numeric_draft(self):
        q.proven_draft(b'2026-12-30T12:01:02.345Z PASS exact complete draft left unpublished, numeric release ID 42\n',42)
    def test_wrong_numeric_draft(self):
        with self.assertRaises(q.Refused):q.proven_draft(b'2026-12-30T12:01:02.345Z PASS exact complete draft left unpublished, numeric release ID 43\n',42)
    def test_forged_numeric_draft(self):
        with self.assertRaises(q.Refused):q.proven_draft(b'2026-12-30T12:01:02.345Z [debug] PASS exact complete draft left unpublished, numeric release ID 42\n',42)
    def test_ambiguous_numeric_draft(self):
        log=b'2026-12-30T12:01:02.345Z PASS exact complete draft left unpublished, numeric release ID 42\n'
        with self.assertRaises(q.Refused):q.proven_draft(log+log,42)
    def test_bad_log_id(self):
        with patch.object(q.subprocess,'run') as c:
            with self.assertRaises(q.Refused):q.job_log(True)
            c.assert_not_called()
    def test_mutation_guard(self):
        with patch.object(q,'cmd') as c:
            with self.assertRaises(q.Refused):q.mutate('repos/'+q.REPO+'/releases','POST',{},'verify',None)
            with self.assertRaises(q.Refused):q.mutate('repos/'+q.REPO+'/releases/42','DELETE',{},'publish',None)
            c.assert_not_called()
if __name__=='__main__':unittest.main()
