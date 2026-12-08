import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient

class Smoke(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.env = patch.dict(os.environ, {'PULSEOS_LOCAL_HOME':cls.tmp.name,'AGENDA_GP_ENV':'local','DATABASE_MODE':'sqlite','AGENDA_GP_AUTH_ENABLED':'1','AGENDA_GP_DB_AUTH_ENABLED':'1','AGENDA_GP_USER':'smoke-admin','AGENDA_GP_PASSWORD':'smoke-password-only','AGENDA_GP_SESSION_SECRET':'smoke-test-secret-not-for-production-12345','AGENDA_GP_SECURE_COOKIE':'0','PULSEOS_ENABLE_LEGACY_STARTUP_RECOVERY':'0'},clear=False)
        cls.env.start()
        import main
        cls.main=main
        cls.client=TestClient(main.app)
        cls.client.__enter__()
    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None,None,None)
        cls.env.stop(); cls.tmp.cleanup()
    def login(self):
        self.client.cookies.clear()
        r=self.client.post('/login',data={'usuario':'smoke-admin','senha':'smoke-password-only'},follow_redirects=False)
        self.assertEqual(r.status_code,303); self.assertEqual(r.headers['location'],'/')
    def test_health_and_protection(self):
        self.client.cookies.clear()
        self.assertEqual(self.client.get('/health').json()['status'],'ok')
        self.assertEqual(self.client.get('/api/auth/me').status_code,401)
    def test_login_pages_and_agenda(self):
        self.login()
        for route in ['/', '/agenda-executiva','/acompanhamentos','/metricas','/admin']:
            r=self.client.get(route,follow_redirects=False); self.assertEqual(r.status_code,200,route)
            self.assertIn('no-store',r.headers.get('cache-control',''),route)
        self.assertEqual(self.client.get('/api/auth/me').json()['login'],'smoke-admin')
        r=self.client.get('/api/agenda/dia?data=2026-12-08'); self.assertEqual(r.status_code,200); self.assertEqual(r.json()['status'],'ok')
    def test_asset_cache_and_gzip(self):
        asset='ae-suite.js'; v=self.main.ASSET_HASHES[asset]
        r=self.client.get(f'/static/{asset}?v={v}',headers={'Accept-Encoding':'gzip'})
        self.assertEqual(r.status_code,200); self.assertIn('immutable',r.headers['cache-control']); self.assertEqual(r.headers.get('content-encoding'),'gzip')
        r=self.client.get(f'/static/{asset}?v=old'); self.assertNotIn('immutable',r.headers.get('cache-control',''))
    def test_origin_rejected(self):
        self.login()
        r=self.client.post('/login',headers={'Origin':'https://untrusted.invalid'},data={}); self.assertEqual(r.status_code,403)
    def test_revocation(self):
        self.login()
        with self.main.get_conn() as c: c.execute('UPDATE usuarios SET ativo=0 WHERE login=?',('smoke-admin',))
        try: self.assertEqual(self.client.get('/api/auth/me').status_code,401)
        finally:
            with self.main.get_conn() as c: c.execute('UPDATE usuarios SET ativo=1 WHERE login=?',('smoke-admin',))

if __name__=='__main__': unittest.main()
