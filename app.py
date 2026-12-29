"""Casa Vila dos Corais: site de reservas + painel de gestão.

Tem banco próprio (casa.db). No primeiro início, copia hóspedes, reservas e
pagamentos do sistema antigo (app.db), que fica guardado sem nenhuma mudança.
"""
import base64, csv, hashlib, io, ipaddress, json, os, re, secrets, socket, sqlite3, threading, time
from datetime import date, datetime, timedelta, timezone
from urllib.parse import quote as urlq, urlparse
from zoneinfo import ZoneInfo

import requests
from dotenv import load_dotenv
from flask import (Flask, Response, abort, jsonify, redirect, render_template, request,
                   send_file, url_for)
from flask_login import LoginManager, current_user, login_required, login_user, logout_user
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import inspect, text
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv()
AQUI = os.path.dirname(os.path.abspath(__file__))
SP = ZoneInfo("America/Sao_Paulo")


def banco_novo(pasta, origem):
    """Banco próprio em pasta/casa.db. Na primeira vez, copia os dados do sistema antigo sem mexer nele."""
    novo = os.path.join(pasta, "casa.db")
    if os.path.exists(novo) or not origem:
        return novo
    tmp = novo + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    if origem.startswith("sqlite"):
        antigo = origem.split("sqlite:///", 1)[-1]
        if not os.path.exists(antigo):
            return novo
        de, para = sqlite3.connect(f"file:{antigo}?mode=ro", uri=True), sqlite3.connect(tmp)
        with para:
            de.backup(para)
        de.close()
        para.close()
    else:
        from sqlalchemy import MetaData, create_engine
        a, b = create_engine(origem), create_engine("sqlite:///" + tmp)
        achadas = set(inspect(a).get_table_names())
        meta = MetaData()
        meta.reflect(a, only=[t for t in ("user", "setting", "guest", "booking", "payment") if t in achadas])
        with a.connect() as ca, b.begin() as cb:
            for t in meta.sorted_tables:
                for c in t.columns:  # valores padrão do Postgres não existem no SQLite
                    c.server_default = None
                t.create(cb)
                linhas = [dict(x) for x in ca.execute(t.select()).mappings()]
                if linhas:
                    cb.execute(t.insert(), linhas)
        a.dispose()
        b.dispose()
    os.replace(tmp, novo)
    print("Dados do sistema antigo copiados para casa.db", flush=True)
    return novo


def database_url():
    url = (os.getenv("DATABASE_URL") or "").replace("postgres://", "postgresql://", 1)
    if os.path.isdir("/var/data"):
        return "sqlite:///" + banco_novo("/var/data", url or "sqlite:////var/data/app.db")
    if url:
        return url
    if os.getenv("RENDER") or os.getenv("RENDER_EXTERNAL_URL"):
        return "sqlite:////tmp/app.db"
    return "sqlite:///app.db"


def pasta_assinaturas():  # pasta usada pelo sistema antigo
    base = "/var/data" if os.path.isdir("/var/data") else "/tmp" if os.getenv("RENDER_EXTERNAL_URL") else AQUI
    return os.path.join(base, "signatures")


app = Flask(__name__)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.config.update(
    SQLALCHEMY_DATABASE_URI=database_url(),
    SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True},
    MAX_CONTENT_LENGTH=12 * 1024 * 1024,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SECURE=bool(os.getenv("RENDER")),
)
db = SQLAlchemy(app)
C, Int, Str, Txt, Flt, Dt, DtT = (db.Column, db.Integer, db.String, db.Text, db.Float, db.Date, db.DateTime)


def agora():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def hoje():
    return datetime.now(SP).date()


# ================= TABELAS =================
class User(db.Model):
    id = C(Int, primary_key=True)
    username = C(Str(80), unique=True, nullable=False, index=True)
    name = C(Str(120))
    password_hash = C(Str(255), nullable=False)
    is_admin = C(db.Boolean, default=True)
    is_authenticated = is_active = True
    is_anonymous = False

    def get_id(self):
        # muda junto com a senha: trocar a senha derruba os outros acessos
        return f"{self.id}:{hashlib.sha256(self.password_hash.encode()).hexdigest()[:16]}"


class Setting(db.Model):
    id = C(Int, primary_key=True)
    key = C(Str(100), unique=True, index=True, nullable=False)
    value = C(Txt)

    @staticmethod
    def get(key, default=None):
        s = Setting.query.filter_by(key=key).first()
        return s.value if s else default

    @staticmethod
    def put(key, value):
        s = Setting.query.filter_by(key=key).first()
        if s:
            s.value = value
        else:
            db.session.add(Setting(key=key, value=value))


class Guest(db.Model):
    id = C(Int, primary_key=True)
    name = C(Str(120), nullable=False, index=True)
    phone = C(Str(50), index=True)
    email = C(Str(120))
    note = C(Txt)
    cpf = C(Str(20), index=True)
    rg = C(Str(30))
    address = C(Str(255))
    companions = C(Txt)
    created_at = C(DtT, default=agora)
    no_promo = C(db.Boolean)   # pediu para não receber divulgação
    promo_at = C(DtT)          # última divulgação enviada
    bookings = db.relationship("Booking", backref="guest", lazy=True, cascade="all, delete-orphan")


class Booking(db.Model):
    id = C(Int, primary_key=True)
    guest_id = C(Int, db.ForeignKey("guest.id"), nullable=False, index=True)
    check_in = C(Dt, nullable=False, index=True)
    check_out = C(Dt, nullable=False, index=True)
    price_total = C(Flt)
    status = C(Str(20), default="pendente")
    payment_method = C(Str(30))
    note = C(Txt)
    deposit_amount = C(Flt)
    installments_count = C(Int)
    installment_value = C(Flt)
    installments_due = C(Txt)
    created_at = C(DtT, default=agora)
    # novos
    source = C(Str(30))
    people = C(Int)
    message = C(Txt)
    token = C(Str(48), index=True)
    hold_until = C(DtT)
    signature = C(Txt)
    signed_at = C(DtT)
    signed_ip = C(Str(60))
    signed_text = C(Txt)
    signed_history = C(Txt)  # contratos assinados que foram refeitos (JSON)
    payments = db.relationship("Payment", backref="booking", lazy=True, cascade="all, delete-orphan",
                               order_by="Payment.due_date")


class Payment(db.Model):
    id = C(Int, primary_key=True)
    booking_id = C(Int, db.ForeignKey("booking.id"), nullable=False, index=True)
    due_date = C(Dt, nullable=False, index=True)
    amount = C(Flt, nullable=False)
    status = C(Str(20), default="pendente", index=True)
    paid_date = C(Dt)
    note = C(Str(200))
    created_at = C(DtT, default=agora)


class Block(db.Model):
    id = C(Int, primary_key=True)
    start = C(Dt, nullable=False)
    end = C(Dt, nullable=False)
    note = C(Str(200))


class Rate(db.Model):
    id = C(Int, primary_key=True)
    name = C(Str(80))
    start = C(Dt, nullable=False)
    end = C(Dt, nullable=False)  # última noite incluída
    nightly = C(Flt, nullable=False)
    min_nights = C(Int)


class Feed(db.Model):
    id = C(Int, primary_key=True)
    name = C(Str(60), nullable=False)
    url = C(Txt)
    last_ok = C(DtT)
    error = C(Str(300))


class FeedEvent(db.Model):
    id = C(Int, primary_key=True)
    feed_id = C(Int, db.ForeignKey("feed.id"), nullable=False, index=True)
    uid = C(Str(300))
    start = C(Dt, nullable=False)
    end = C(Dt, nullable=False)
    summary = C(Str(300))


class Photo(db.Model):
    id = C(Int, primary_key=True)
    file = C(Str(120))        # foto que veio com o site
    data = C(db.LargeBinary)  # foto enviada pelo painel
    caption = C(Str(160))
    position = C(Int, default=0)
    visible = C(db.Boolean, default=True)


# ================= CONFIGURAÇÕES =================
PADRAO = {
    "site_nome": "Casa Vila dos Corais",
    "site_titulo": "Sua casa de praia em Bertioga",
    "site_texto": "Sobrado inteiro só para você, com duas suítes, rede na varanda e palmeiras na frente. "
                  "No Centro de Bertioga, a poucos passos da praia.",
    "whatsapp": "",
    "max_hospedes": "7",
    "min_noites": "2",
    "hora_entrada": "14:00",
    "hora_saida": "11:00",
    "diaria": "0",
    "diaria_fds": "0",
    "taxa_limpeza": "0",
    "sinal_pct": "50",
    "saldo_dias": "7",
    "segura_horas": "24",
    "locador_nome": os.getenv("LOCADOR_NOME", "Divalcir Tambalo"),
    "locador_cpf": os.getenv("LOCADOR_CPF", ""),
    "imovel": os.getenv("IMOVEL_DESC", "Casa de Praia, Condomínio Vila dos Corais"),
    "imovel_endereco": "Condomínio Vila dos Corais, Centro, Bertioga/SP",
    "pix_chave": os.getenv("PIX_CHAVE", ""),
    "pix_nome": "",
    "wifi_nome": os.getenv("WIFI_NOME", ""),
    "wifi_senha": os.getenv("WIFI_SENHA", ""),
    "portaria_senha": os.getenv("PORTARIA_SENHA", ""),
    "acesso_obs": "",
    "regras": "Respeitar o silêncio e os horários definidos pelo condomínio.\n"
              "Usar apenas a vaga de garagem indicada.\n"
              "Não fumar dentro da casa.\n"
              "Animais de estimação somente com autorização prévia.\n"
              "Desligar ventiladores, luzes e ar-condicionado ao sair.",
    "inventario": "Sala: sofás, painel com TV, mesa de jantar com 6 cadeiras.\n"
                  "Cozinha: geladeira, fogão, micro-ondas, purificador de água, louças e panelas.\n"
                  "Suítes: camas, armários e ar-condicionado.\n"
                  "Varanda: rede.",
    "cancelamento": "O cancelamento deverá ser comunicado por escrito. Com 30 dias ou mais de antecedência da entrada, "
                    "o LOCADOR devolverá todo o valor pago. Entre 29 e 15 dias, devolverá 50% do valor pago. "
                    "Com menos de 15 dias, o sinal ficará retido, salvo se as datas forem alugadas novamente.",
    "caucao": "Não é exigida caução nesta locação.",
}
PROMO_PADRAO = """Oi, {nome}! Tudo bem? 🌴

Aqui é da {casa}, em Bertioga. Foi muito bom ter você com a gente, e lembrei de você para a próxima praia!

A casa está com estas datas livres:
{datas_livres}

Você vê as fotos e escolhe os dias por aqui:
{link}

Qualquer dúvida, é só me responder. E se preferir não receber estes avisos, me fala que eu tiro você da lista. 😊"""
INTERNAS = {"contract_template", "wa_message_template", "assinatura_locador", "ical_token", "secret_key"}
MSG_PADRAO = "Olá {nome}! Sua reserva de {check_in} a {check_out} está {status}. Valor: {valor}. Acompanhe por aqui: {link}"


def cfg():
    out = dict(PADRAO)
    out.update({s.key: s.value or "" for s in Setting.query.all() if s.key in PADRAO})
    return out


def num(v, d=0.0):
    if isinstance(v, (int, float)):
        return float(v)
    v = str(v or "").replace("R$", "").strip()
    if "," in v:
        v = v.replace(".", "").replace(",", ".")
    try:
        n = float(v)
        return n if abs(n) < 1e9 else d
    except ValueError:
        return d


def dia(v):
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise Erro("Data inválida.")


def br(d):
    return d.strftime("%d/%m/%Y") if d else "-"


def reais(v):
    return "a combinar" if v is None else f"R$ {v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def fone_wa(p):
    n = re.sub(r"\D", "", p or "")
    return n if (p or "").strip().startswith("+") or len(n) > 11 else ("55" + n if n else "")


class Erro(Exception):
    pass


@app.errorhandler(Erro)
def _erro(e):
    db.session.rollback()
    return jsonify(erro=str(e)), 400


# ================= INÍCIO E MIGRAÇÃO =================
FOTOS_INICIAIS = [
    ("fachada.jpg", "Fachada, com rede na varanda"), ("condominio.jpg", "Rua interna do condomínio"),
    ("sala.jpg", "Sala de estar"), ("jantar.jpg", "Mesa de jantar para 6"),
    ("suite.jpg", "Suíte principal"), ("suite2.jpg", "Suíte com ar-condicionado"),
    ("banheiro.jpg", "Banheiro da suíte"), ("cozinha.jpg", "Cozinha equipada"),
    ("jardim.jpg", "Jardins do condomínio"), ("entrada.jpg", "Entrada e escada"),
]


def modelo_padrao():
    with open(os.path.join(AQUI, "contrato_padrao.txt"), encoding="utf-8") as f:
        return f.read().strip()


BLOCO_DADOS = "PAGAMENTO E INTERNET\nChave PIX: {pix}\nWi-Fi: {wifi_nome} / Senha: {wifi_senha}"


def ligar_campos(t):
    """Troca PIX e Wi-Fi escritos à mão no contrato pelos campos que vêm de Ajustes."""
    env = {k: (os.getenv(k) or "").strip() for k in ("PIX_CHAVE", "WIFI_NOME", "WIFI_SENHA")}
    if "{pix_nome}" not in t:
        t = t.replace("{pix_chave}", "{pix}")
    out = []
    for ln in t.replace("\r\n", "\n").split("\n"):
        wifi, pix = re.search(r"wi.?fi", ln, re.I), re.search(r"\bpix\b", ln, re.I)
        if wifi and "{wifi_" not in ln:
            for k, campo in (("WIFI_SENHA", "{wifi_senha}"), ("WIFI_NOME", "{wifi_nome}")):
                if len(env[k]) > 3:
                    ln = ln.replace(env[k], campo)
            m = re.match(r"^([^:]{0,40}):\s*(\S.{0,80})$", ln)
            if "{wifi_" not in ln and m and re.search(r"wi.?fi", m[1], re.I):
                ln = m[1] + (": {wifi_senha}" if re.search("senha", m[1], re.I) else
                             ": {wifi_nome} / Senha: {wifi_senha}" if re.search("senha", m[2], re.I) else ": {wifi_nome}")
        elif pix and "{pix" not in ln:
            if len(env["PIX_CHAVE"]) > 4:
                ln = ln.replace(env["PIX_CHAVE"], "{pix}")
            m = re.match(r"^([^:]{0,40}):\s*(\S.{0,90})$", ln)
            if "{pix" not in ln and m and re.search(r"chave|^\W*pix\W*$", m[1], re.I) and re.search(r"\bpix\b", m[1], re.I):
                ln = m[1] + ": {pix}"
        out.append(ln)
    t = "\n".join(out)
    falta = [x for x, ok in zip(BLOCO_DADOS.split("\n")[1:], ("{pix" in t, "{wifi_nome}" in t and "{wifi_senha}" in t)) if not ok]
    if falta:
        bloco = "\n".join(["PAGAMENTO E INTERNET"] + falta) + "\n\n"
        i = t.find("{assinatura_loca")
        t = t[:i] + bloco + t[i:] if i >= 0 else t.rstrip() + "\n\n" + bloco.rstrip()
    return t


RE_ASSINA = re.compile(r"(\{assinatura_(?:locador|locatario)\})[ \t]*(?:\s*\n[ \t]*_{5,}[ \t]*(?=\n|$))"
                       r"(?:\s*\n[^\n]{0,120}[–—-][ \t]*(?:locador|locat[áa]ri[oa])(?:\(a\))?[ \t.]*(?=\n|$))?", re.I)


def ligar_frases(t):
    """PIX, Wi-Fi e senha da casa escritos no meio das cláusulas passam a vir de Ajustes.
    Devolve o texto novo e a senha da casa que estava escrita nele."""
    porta, out = "", []
    t = re.sub(r"PAGAMENTO E INTERNET\n(?:Chave PIX: [^\n]*\n?)?(?:Wi-Fi: [^\n]*\n?)?\n*", "", t.replace("\r\n", "\n"))
    for ln in t.split("\n"):
        if re.search(r"wi.?fi", ln, re.I) and not ("{wifi_nome}" in ln and "{wifi_senha}" in ln):
            novo = re.sub(r"(rede\s*:\s*)[^|/;]+?(\s*[|/;,–-]\s*senha\s*:\s*)\S+", r"\1{wifi_nome}\2{wifi_senha}", ln, flags=re.I)
            if novo == ln:
                novo = re.sub(r"^([^:]*wi.?fi[^:]*:\s*)[^|/;]+?(\s*[|/;,–-]\s*senha\s*:\s*)\S+", r"\1{wifi_nome}\2{wifi_senha}", ln, flags=re.I)
            ln = novo
        elif re.search(r"\bpix\b", ln, re.I) and "{pix" not in ln:
            ln = re.sub(r"(\bpix\b\s*)\([^)]{5,80}\)(\s*,?\s*em nome de\s+)[^,:;.{]{3,60}?(?:\s*,?\s*(?:no|na|do)\s+banco\s+[^,:;.]{2,30}?)?(?=\s*(?:[,:;.]|$))",
                        r"\1({pix_chave})\2{pix_nome}", ln, flags=re.I)
        else:
            m = re.match(r"^(.*\bsenha\s+(?:para entrar|d[aeo] (?:porta|portaria|entrada|port[ãa]o|casa|im[óo]vel))[^:]{0,40}:\s*)([^\s{]\S{2,20})\s*$", ln, re.I)
            if m:
                ln, porta = m[1] + "{portaria_senha}", m[2]
        out.append(ln)
    t = "\n".join(out)
    t = re.sub(r"R\$\s*\{valor\}", "{valor}", t).replace("{valor} ,", "{valor},")
    return ligar_campos(RE_ASSINA.sub(r"\1", t)), porta


def iniciar():
    db.create_all()
    insp = inspect(db.engine)
    for t in db.metadata.sorted_tables:  # colunas novas em tabelas antigas
        tem = {c["name"] for c in insp.get_columns(t.name)}
        for c in t.columns:
            if c.name not in tem:
                tipo = c.type.compile(db.engine.dialect)
                db.session.execute(text(f'ALTER TABLE "{t.name}" ADD COLUMN "{c.name}" {tipo}'))
    db.session.commit()
    for u in User.query.all():  # senha de fábrica do sistema antigo não pode ficar valendo
        if check_password_hash(u.password_hash, "admin"):
            senha = secrets.token_urlsafe(9)
            u.password_hash = generate_password_hash(senha)
            Setting.put("senha_provisoria", "1")
            print(f"*** Primeiro acesso ao painel: usuário {u.username} / senha {senha} ***", flush=True)
    if not User.query.first():
        senha = os.getenv("ADMIN_PASSWORD") or secrets.token_urlsafe(9)
        nome = os.getenv("ADMIN_USERNAME", "admin")
        db.session.add(User(username=nome, name="Admin", password_hash=generate_password_hash(senha)))
        if not os.getenv("ADMIN_PASSWORD"):
            Setting.put("senha_provisoria", "1")
            print(f"*** Primeiro acesso ao painel: usuário {nome} / senha {senha} ***", flush=True)
    atual = Setting.get("contract_template")
    if atual is None or (atual.startswith("CONTRATO DE LOCAÇÃO\n\nLOCADOR: {locador_nome}\nLOCATÁRIO: {nome} (CPF")
                         and len(atual) < 520):  # modelo de exemplo antigo, nunca editado
        Setting.put("contract_template", modelo_padrao())
    if not Setting.get("contrato_campos_v2"):
        atual = Setting.get("contract_template") or ""
        igual = hashlib.sha256(" ".join(atual.split()).encode()).hexdigest() == "73ae65d0c9a436e0d292ee1d0fef0000e149aa931ff1a4239a5664f5ecef5f55"
        novo = modelo_padrao() if igual else ligar_campos(atual)
        if novo != atual:
            Setting.put("contract_template_anterior", atual)
            Setting.put("contract_template", novo)
        Setting.put("contrato_campos_v2", "1")
    if not Setting.get("contrato_campos_v3"):
        atual = Setting.get("contract_template") or ""
        novo, porta = ligar_frases(atual)
        if novo != atual:
            Setting.put("contract_template_anterior_v3", atual)
            Setting.put("contract_template", novo)
        if porta and not cfg()["portaria_senha"]:
            Setting.put("portaria_senha", porta)
        Setting.put("contrato_campos_v3", "1")
    if Setting.get("wa_message_template") is None:
        Setting.put("wa_message_template", MSG_PADRAO)
    if not Setting.get("capacidade_7"):  # corrige uma vez o número inicial, se já estava salvo no painel
        if Setting.get("max_hospedes") == "6":
            Setting.put("max_hospedes", "7")
        Setting.put("capacidade_7", "1")
    for k in ("ical_token", "secret_key"):
        if not Setting.get(k):
            Setting.put(k, secrets.token_urlsafe(32 if k == "secret_key" else 18))
    if not Setting.get("assinatura_locador"):
        antiga = os.path.join(pasta_assinaturas(), "locador.png")
        if os.path.isfile(antiga):
            with open(antiga, "rb") as f:
                Setting.put("assinatura_locador", base64.b64encode(f.read()).decode())
    if not Photo.query.first():
        for i, (f, leg) in enumerate(FOTOS_INICIAIS):
            db.session.add(Photo(file=f, caption=leg, position=i, visible=True))
    for b in Booking.query.filter(Booking.token.is_(None)).all():
        b.token = secrets.token_urlsafe(18)
        b.source = b.source or "direto"
        antiga = os.path.join(pasta_assinaturas(), f"tenant_{b.id}.png")
        if not b.signature and os.path.isfile(antiga):
            with open(antiga, "rb") as f:
                b.signature = base64.b64encode(f.read()).decode()
            b.signed_at = datetime.fromtimestamp(os.path.getmtime(antiga), timezone.utc).replace(tzinfo=None)
    db.session.commit()
    app.secret_key = os.getenv("SECRET_KEY") or Setting.get("secret_key")


# ================= DISPONIBILIDADE E PREÇO =================
def ativa(b):
    if b.status == "cancelada":
        return False
    return not (b.status == "pendente" and b.hold_until and b.hold_until < agora())


def ocupados(sem_reserva=None, sem_feed=None):
    """[(início, fim, origem, texto)], com fim = dia da saída (livre para nova entrada)."""
    out = [(b.check_in, b.check_out, "reserva", b.guest.name) for b in Booking.query.all()
           if b.id != sem_reserva and ativa(b)]
    out += [(x.start, x.end, "bloqueio", x.note or "Bloqueado") for x in Block.query.all()]
    nomes = {f.id: f.name for f in Feed.query.all()}
    out += [(e.start, e.end, nomes.get(e.feed_id, "Calendário"), e.summary or "") for e in FeedEvent.query.all()
            if e.feed_id != sem_feed]
    return out


def conflito(ci, co, sem_reserva=None):
    for s, e, origem, txt in ocupados(sem_reserva):
        if s < co and e > ci:
            return f"{br(s)} a {br(e)} ({txt if origem in ('reserva', 'bloqueio') else origem})"


def orcamento(ci, co):
    c, tarifas = cfg(), Rate.query.all()
    base, fds = num(c["diaria"]), num(c["diaria_fds"])
    minimo, total, d, falta = int(num(c["min_noites"], 1)), 0.0, ci, False
    while d < co:
        # quando duas tarifas cobrem o dia, vale a de período mais curto
        r = min((t for t in tarifas if t.start <= d <= t.end), key=lambda t: t.end - t.start, default=None)
        v = r.nightly if r else (fds if fds and d.weekday() in (4, 5) else base)
        if r and r.min_nights:
            minimo = max(minimo, r.min_nights)
        falta = falta or not v
        total += v
        d += timedelta(1)
    limpeza = num(c["taxa_limpeza"])
    return {"noites": (co - ci).days, "minimo": minimo, "diarias": round(total, 2), "limpeza": limpeza,
            "total": None if falta else round(total + limpeza, 2)}


def gerar_parcelas(b):
    """Sinal hoje e saldo antes da entrada, conforme as configurações."""
    if b.payments or not b.price_total:
        return
    c = cfg()
    sinal = b.deposit_amount or round(b.price_total * min(num(c["sinal_pct"]), 100) / 100, 2)
    resto = round(b.price_total - sinal, 2)
    if sinal > 0:
        b.payments.append(Payment(due_date=hoje(), amount=sinal, status="pendente", note="Sinal"))
    if resto > 0:
        venc = max(hoje(), b.check_in - timedelta(int(num(c["saldo_dias"]))))
        b.payments.append(Payment(due_date=venc, amount=resto, status="pendente", note="Saldo"))
    b.deposit_amount = sinal


# ================= CALENDÁRIOS EXTERNOS (iCal) =================
DOMINIO = "casa-vila-dos-corais"


def ler_ics(txt):
    txt = re.sub(r"\r?\n[ \t]", "", txt)
    if "BEGIN:VCALENDAR" not in txt:
        raise Erro("O link não é de um calendário iCal.")
    evs = []
    for bloco in re.findall(r"BEGIN:VEVENT(.*?)END:VEVENT", txt, re.S):
        def campo(n):
            m = re.search(rf"^{n}(?:;[^:\r\n]*)?:(.*?)\s*$", bloco, re.M)
            return m.group(1).strip() if m else ""
        try:
            ini = datetime.strptime(campo("DTSTART")[:8], "%Y%m%d").date()
        except ValueError:
            continue
        try:
            fim = datetime.strptime(campo("DTEND")[:8], "%Y%m%d").date()
        except ValueError:
            fim = ini + timedelta(1)
        if campo("STATUS").upper() == "CANCELLED":
            continue
        evs.append((campo("UID")[:300], ini, max(fim, ini + timedelta(1)), campo("SUMMARY")[:300]))
    return evs


def url_segura(url):
    p = urlparse(url)
    if p.scheme != "https" or not p.hostname:
        raise Erro("Use um link que comece com https://")
    try:
        ips = {i[4][0] for i in socket.getaddrinfo(p.hostname, 443)}
    except OSError:
        raise Erro("Endereço do calendário não encontrado.")
    if any(not ipaddress.ip_address(i).is_global for i in ips):
        raise Erro("Endereço do calendário não permitido.")


def baixar_ics(url):
    for _ in range(4):
        url_segura(url)
        r = requests.get(url, timeout=15, allow_redirects=False, stream=True, headers={"User-Agent": "CasaDePraia/1.0"})
        if r.is_redirect:
            url = requests.compat.urljoin(url, r.headers["location"])
            continue
        if r.status_code != 200:
            raise Erro(f"O calendário respondeu com erro {r.status_code}.")
        corpo = r.raw.read(3_000_000, decode_content=True)
        return corpo.decode("utf-8", "replace")
    raise Erro("O link do calendário redireciona demais.")


def sincronizar(feed):
    if not feed.url:
        return
    try:
        evs = ler_ics(baixar_ics(feed.url))
        nossos = {(s, e) for s, e, _, _ in ocupados(sem_feed=feed.id)}
        FeedEvent.query.filter_by(feed_id=feed.id).delete()
        for uid, s, e, resumo in evs:
            if e < hoje() - timedelta(60):
                continue
            # o outro site devolve as datas que nós mesmos mandamos: ignora esse eco
            if DOMINIO in uid or ((s, e) in nossos and not resumo.lower().startswith("reserv")):
                continue
            db.session.add(FeedEvent(feed_id=feed.id, uid=uid, start=s, end=e, summary=resumo))
        feed.last_ok, feed.error = agora(), None
        db.session.commit()
    except Exception as ex:  # mantém as datas da última leitura boa
        db.session.rollback()
        feed.error = (str(ex) if isinstance(ex, Erro) else "Não consegui abrir o calendário agora.")[:300]
        db.session.commit()
        app.logger.warning("Calendário %s: %s", feed.name, ex)


def laco_sync():
    while True:
        try:
            with app.app_context():
                for f in Feed.query.all():
                    sincronizar(f)
                    db.session.commit()
        except Exception as ex:
            app.logger.warning("Sincronização: %s", ex)
        time.sleep(20 * 60)


_trava, _laco = threading.Lock(), []


@app.before_request
def ligar_sync():
    if not _laco and not app.testing and not os.getenv("SEM_SYNC"):
        with _trava:
            if not _laco:
                _laco.append(threading.Thread(target=laco_sync, daemon=True))
                _laco[0].start()


@app.get("/ical/<token>/<int:feed_id>.ics")
def ical(token, feed_id):
    if not secrets.compare_digest(token.encode(), (Setting.get("ical_token") or "").encode()):
        abort(404)
    li = ["BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:-//{DOMINIO}//PT-BR", "CALSCALE:GREGORIAN"]
    carimbo = agora().strftime("%Y%m%dT%H%M%SZ")
    for s, e in sorted({(s, e) for s, e, _, _ in ocupados(sem_feed=feed_id) if e >= hoje()}):
        li += ["BEGIN:VEVENT", f"UID:{s:%Y%m%d}-{e:%Y%m%d}@{DOMINIO}", f"DTSTAMP:{carimbo}",
               f"DTSTART;VALUE=DATE:{s:%Y%m%d}", f"DTEND;VALUE=DATE:{e:%Y%m%d}", "SUMMARY:Reservado", "END:VEVENT"]
    return Response("\r\n".join(li + ["END:VCALENDAR", ""]), mimetype="text/calendar")


# ================= CONTRATO E PDF =================
MESES = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()


def lista(t):
    return "\n".join("• " + x.strip() for x in (t or "").splitlines() if x.strip()) or "-"


def texto_contrato(b):
    if b.signed_text:
        return b.signed_text
    c, g = cfg(), b.guest
    if b.payments:
        parc = "\n".join(f"• {p.note or 'Parcela'}: {reais(p.amount)}, com vencimento em {br(p.due_date)}" for p in b.payments)
    else:
        parc = "• Conforme combinado entre as partes."
    acomp = ", ".join(x.strip(" -–,") for x in (g.companions or "").splitlines() if x.strip(" -–,")) or "nenhum"
    h = hoje()
    v = dict(c, nome=g.name, cpf=g.cpf or "-", rg=g.rg or "-", endereco=g.address or "-", telefone=g.phone or "-",
             email=g.email or "-", acompanhantes=acomp, check_in=br(b.check_in), check_out=br(b.check_out),
             noites=(b.check_out - b.check_in).days, hospedes=b.people or c["max_hospedes"], valor=reais(b.price_total),
             forma_pagamento=b.payment_method or "PIX", parcelas=parc, regras=lista(c["regras"]),
             inventario=lista(c["inventario"]), data_contrato=br(h),
             data_contrato_extenso=f"{h.day} de {MESES[h.month - 1]} de {h.year}",
             pagamento="", pagamento_info=parc)
    for k in ("locador_cpf", "pix_chave", "wifi_nome", "wifi_senha", "portaria_senha"):
        v[k] = v[k] or "-"
    v["pix"] = v["pix_chave"] + (f", em nome de {c['pix_nome']}" if c["pix_nome"] and c["pix_chave"] else "")
    v["pix_nome"] = c["pix_nome"] or c["locador_nome"]
    t = RE_ASSINA.sub(r"\1", Setting.get("contract_template") or "")
    t = re.sub(r"\{(\w+)\}", lambda m: str(v[m[1]]) if m[1] in v else m[0], t)
    return re.sub(r"\b(Rua|Avenida|Av\.) \1(?=\s)", r"\1", t.replace("R$ R$", "R$"))


def desfazer_assinatura(b):
    """Guarda o contrato assinado no histórico e libera uma nova assinatura."""
    hist = json.loads(b.signed_history or "[]")
    hist.append({"texto": b.signed_text, "assinatura": b.signature, "ip": b.signed_ip,
                 "quando": b.signed_at.isoformat() if b.signed_at else None})
    b.signed_history = json.dumps(hist, ensure_ascii=False)
    b.signature = b.signed_text = b.signed_at = b.signed_ip = None


def montar_pdf(titulo, corpo, b=None, assinado=True):
    from reportlab.lib.colors import HexColor
    from reportlab.lib.enums import TA_JUSTIFY
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import HRFlowable, Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table
    from xml.sax.saxutils import escape
    azul = HexColor("#1f3f8a")
    P = lambda n, **k: ParagraphStyle(n, **{"fontName": "Helvetica", "fontSize": 10.5, "leading": 15, **k})
    normal, item = P("n", alignment=TA_JUSTIFY, spaceAfter=6), P("i", leftIndent=12, spaceAfter=2)
    h1 = P("h1", fontName="Helvetica-Bold", fontSize=16, leading=20, textColor=azul, spaceAfter=12)
    h2 = P("h2", fontName="Helvetica-Bold", fontSize=10.5, textColor=azul, spaceBefore=8, spaceAfter=3, keepWithNext=1)
    mini = P("m", fontSize=8, leading=11, textColor=HexColor("#555555"))
    nome_casa = cfg()["site_nome"]
    marca = hashlib.sha256(b.signed_text.encode()).hexdigest() if b and b.signed_text else ""

    def rodape(cv, doc):
        cv.saveState()
        cv.setFillColor(azul)
        cv.rect(0, A4[1] - .45 * cm, A4[0], .45 * cm, stroke=0, fill=1)
        cv.setFillColor(HexColor("#555555"))
        cv.setFont("Helvetica", 8)
        cv.drawString(2 * cm, 1.1 * cm, nome_casa + (f"  |  Registro {marca[:24]}" if marca else ""))
        cv.drawRightString(A4[0] - 2 * cm, 1.1 * cm, f"Página {doc.page}")
        cv.restoreState()

    def assinatura(quem):
        img, nome, det = None, "", ""
        if quem == "locador":
            img, nome = Setting.get("assinatura_locador"), f"{cfg()['locador_nome']} (LOCADOR)"
        elif b:
            img, nome = (b.signature if assinado else None), f"{b.guest.name} (LOCATÁRIO)"
            if b.signed_at and img:
                t = b.signed_at.replace(tzinfo=timezone.utc).astimezone(SP)
                det = f"Assinado eletronicamente em {t:%d/%m/%Y às %H:%M} (horário de Brasília)" + (f", IP {b.signed_ip}" if b.signed_ip else "")
        fl = [Spacer(1, .4 * cm)]
        try:
            im = Image(io.BytesIO(base64.b64decode(img)))
            k = min(6 * cm / im.imageWidth, 2 * cm / im.imageHeight)
            im.drawWidth, im.drawHeight, im.hAlign = im.imageWidth * k, im.imageHeight * k, "LEFT"
            fl.append(im)
        except Exception:
            fl.append(Spacer(1, 1.4 * cm))
        fl += [HRFlowable(width=7.4 * cm, hAlign="LEFT", thickness=.7, color=HexColor("#222222")), Paragraph(escape(nome), normal)]
        return fl + ([Paragraph(escape(det), mini)] if det else [])

    fl, primeira = [], True
    par = "{assinatura_locador}\n{assinatura_locatario}"
    corpo = RE_ASSINA.sub(r"\1", corpo)
    corpo = re.sub(r"\{assinatura_locador\}\s*\{assinatura_locatario\}", par.replace("\n", "|"), corpo)
    for ln in corpo.splitlines():
        s = ln.strip()
        if s in ("{assinatura_locador}", "{assinatura_locatario}"):
            fl.append(KeepTogether(assinatura(s[12:-1])))
        elif s == par.replace("\n", "|"):  # as duas lado a lado
            fl.append(Table([[assinatura("locador"), assinatura("locatario")]], colWidths=[8.5 * cm] * 2, hAlign="LEFT",
                            style=[("VALIGN", (0, 0), (-1, -1), "BOTTOM" if not (b and b.signed_at) else "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
        elif not s:
            fl.append(Spacer(1, 4))
        elif primeira:
            fl.append(Paragraph(escape(s), h1))
            primeira = False
        elif s.startswith("•"):
            fl.append(Paragraph(escape(s), item))
        elif re.match(r"CL[ÁA]USULA|Regras do Condom", s, re.I) or (s.isupper() and len(s) > 8):
            fl.append(Paragraph(escape(s), h2))
        else:
            fl.append(Paragraph(escape(s), normal))
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, title=titulo, leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.8 * cm,
                      bottomMargin=2 * cm).build(fl, onFirstPage=rodape, onLaterPages=rodape)
    buf.seek(0)
    return buf


def pdf_contrato(b):
    return send_file(montar_pdf("Contrato de locação", texto_contrato(b), b), mimetype="application/pdf",
                     download_name=f"contrato_reserva_{b.id}.pdf")


# ================= SITE =================
LIMITE = {}


def limitar(chave, maximo, janela):
    k, t = (chave, request.remote_addr), time.time()
    LIMITE[k] = [x for x in LIMITE.get(k, []) if t - x < janela]
    if len(LIMITE[k]) >= maximo:
        raise Erro("Muitas tentativas. Espere alguns minutos e tente de novo.")
    LIMITE[k].append(t)
    if len(LIMITE) > 5000:
        LIMITE.clear()


def datas_ocupadas():
    ini, faixas = hoje() - timedelta(1), []
    for s, e in sorted((s, e) for s, e, _, _ in ocupados() if e > ini):
        if faixas and s <= faixas[-1][1]:
            faixas[-1][1] = max(faixas[-1][1], e)
        else:
            faixas.append([s, e])
    return [[s.isoformat(), e.isoformat()] for s, e in faixas]


def foto_url(p):
    return url_for("static", filename="fotos/" + p.file) if p.file else url_for("foto", pid=p.id)


def dados_site():
    c = cfg()
    pub = ("site_nome site_titulo site_texto whatsapp max_hospedes min_noites hora_entrada hora_saida diaria "
           "diaria_fds taxa_limpeza sinal_pct regras").split()
    return {"cfg": {k: c[k] for k in pub}, "ocupados": datas_ocupadas(), "hoje": hoje().isoformat(),
            "tarifas": [linha_tarifa(r) for r in Rate.query.all()],
            "fotos": [{"url": foto_url(p), "legenda": p.caption or ""} for p in
                      Photo.query.filter_by(visible=True).order_by(Photo.position, Photo.id)]}


@app.get("/")
def index():
    return render_template("site.html", d=dados_site(), c=cfg())


@app.get("/foto/<int:pid>.jpg")
def foto(pid):
    p = db.get_or_404(Photo, pid)
    if not p.data:
        abort(404)
    r = Response(p.data, mimetype="image/jpeg")
    r.headers["Cache-Control"] = "public, max-age=604800"
    return r


@app.get("/api/disponibilidade")
def api_disp():
    return jsonify(ocupados=datas_ocupadas())


def recebe():
    d = request.get_json(silent=True)
    if not isinstance(d, dict):
        raise Erro("Pedido inválido.")
    return d


def s_(d, k, n=200):
    return str(d.get(k) or "").strip()[:n]


_reserva = threading.Lock()


@app.post("/api/pedido")
def api_pedido():
    d = recebe()
    if s_(d, "site"):  # campo escondido: só robô preenche
        return jsonify(ok=True, link="/")
    limitar("pedido", 6, 3600)
    c, nome, tel = cfg(), s_(d, "nome", 120), s_(d, "telefone", 50)
    ci, co, pessoas = dia(d.get("entrada")), dia(d.get("saida")), int(num(d.get("hospedes"), 1))
    if len(nome) < 3 or len(re.sub(r"\D", "", tel)) < 10:
        raise Erro("Preencha seu nome e um telefone com DDD.")
    if ci < hoje() or co <= ci or (co - ci).days > 90 or ci > hoje() + timedelta(730):
        raise Erro("Escolha datas válidas, de até 90 noites.")
    if not 1 <= pessoas <= int(num(c["max_hospedes"], 7)):
        raise Erro(f"A casa recebe até {c['max_hospedes']} pessoas.")
    q = orcamento(ci, co)
    if q["noites"] < q["minimo"]:
        raise Erro(f"Nessas datas o mínimo é de {q['minimo']} noites.")
    with _reserva:
        if conflito(ci, co):
            raise Erro("Essas datas acabaram de ser reservadas. Escolha outras, por favor.")
        g = Guest(name=nome, phone=tel, email=s_(d, "email", 120))
        b = Booking(guest=g, check_in=ci, check_out=co, people=pessoas, price_total=q["total"], status="pendente",
                    source="site", message=s_(d, "mensagem", 1000), payment_method="PIX", token=secrets.token_urlsafe(18),
                    hold_until=agora() + timedelta(hours=num(c["segura_horas"], 24)))
        db.session.add(b)
        db.session.commit()
    link = url_for("reserva", token=b.token, _external=True)
    msg = (f"Olá! Fiz um pedido de reserva pelo site.\n{nome}, {br(ci)} a {br(co)}, {pessoas} pessoa(s)."
           f"\nValor: {reais(b.price_total)}\n{link}")
    whatsapp_api(c["whatsapp"], f"Novo pedido no site: {msg}")
    wa = f"https://wa.me/{fone_wa(c['whatsapp'])}?text={urlq(msg)}" if c["whatsapp"] else ""
    return jsonify(ok=True, link=link, whatsapp=wa, total=b.price_total)


def whatsapp_api(para, texto):
    """Envio automático pela API oficial da Meta. Só funciona com WHATSAPP_TOKEN configurado."""
    tk, pid, n = os.getenv("WHATSAPP_TOKEN", "").strip(), os.getenv("WHATSAPP_PHONE_NUMBER_ID", "").strip(), fone_wa(para)
    if not (tk and pid and n):
        return False
    try:
        r = requests.post(f"https://graph.facebook.com/{os.getenv('WHATSAPP_API_VERSION', 'v20.0')}/{pid}/messages", timeout=10,
                          headers={"Authorization": f"Bearer {tk}"},
                          json={"messaging_product": "whatsapp", "to": n, "type": "text", "text": {"body": texto}})
        return r.ok
    except requests.RequestException:
        return False


# ----- página do hóspede
def da_reserva(token):
    return Booking.query.filter_by(token=token).first_or_404()


def cpf_ok(c):
    n = [int(x) for x in re.sub(r"\D", "", c or "")]
    if len(n) != 11 or len(set(n)) == 1:
        return False
    return all((sum(a * b for a, b in zip(n, range(t + 1, 1, -1))) * 10 % 11) % 10 == n[t] for t in (9, 10))


@app.get("/reserva/<token>")
def reserva(token):
    b = da_reserva(token)
    c = cfg()
    perto = b.status == "confirmada" and b.signature and hoje() >= b.check_in - timedelta(3) and hoje() <= b.check_out
    r = app.make_response(render_template(
        "reserva.html", b=b, g=b.guest, c=c, br=br, reais=reais, ativa=ativa(b), perto=perto,
        contrato=texto_contrato(b).replace("{assinatura_locador}", c["locador_nome"] + " (LOCADOR)").replace("{assinatura_locatario}", b.guest.name + " (LOCATÁRIO)"),
        wa=f"https://wa.me/{fone_wa(c['whatsapp'])}" if c["whatsapp"] else ""))
    r.headers["X-Robots-Tag"] = "noindex"
    r.headers["Referrer-Policy"] = "no-referrer"
    r.headers["Cache-Control"] = "no-store"
    return r


@app.post("/api/reserva/<token>/dados")
def reserva_dados(token):
    b, d = da_reserva(token), recebe()
    if b.status != "confirmada" or b.signature:
        raise Erro("Esta reserva não aceita mudanças agora.")
    if not cpf_ok(s_(d, "cpf")):
        raise Erro("Confira o CPF: o número não é válido.")
    if len(s_(d, "endereco")) < 8:
        raise Erro("Preencha seu endereço completo.")
    g = b.guest
    g.cpf, g.rg, g.address, g.companions = s_(d, "cpf", 20), s_(d, "rg", 30), s_(d, "endereco", 255), s_(d, "acompanhantes", 1500)
    db.session.commit()
    return jsonify(ok=True)


@app.post("/api/reserva/<token>/assinar")
def reserva_assinar(token):
    b, d = da_reserva(token), recebe()
    if b.status != "confirmada" or b.signature:
        raise Erro("Este contrato não está disponível para assinatura.")
    if not b.guest.cpf or not b.guest.address:
        raise Erro("Preencha seus dados antes de assinar.")
    if d.get("aceito") is not True:
        raise Erro("Marque que você leu e concorda com o contrato.")
    m = re.fullmatch(r"data:image/png;base64,([A-Za-z0-9+/=]{200,400000})", str(d.get("assinatura") or ""))
    bruto = base64.b64decode(m[1]) if m else b""
    if not bruto.startswith(b"\x89PNG"):
        raise Erro("Faça sua assinatura no quadro.")
    # guarda o texto exato que foi assinado
    b.signed_text, b.signature = texto_contrato(b), m[1]
    b.signed_at, b.signed_ip = agora(), request.remote_addr
    db.session.commit()
    return jsonify(ok=True)


@app.get("/reserva/<token>/contrato.pdf")
def reserva_pdf(token):
    b = da_reserva(token)
    if b.status != "confirmada":
        abort(404)
    return pdf_contrato(b)


@app.route("/sign/<int:_id>")
def assinatura_antiga(_id):
    return "Este link de assinatura foi substituído. Peça o novo link ao proprietário.", 410


# ================= ACESSO AO PAINEL =================
login_manager = LoginManager(app)
login_manager.login_view = "login"


@login_manager.user_loader
def carregar_usuario(uid):
    u = db.session.get(User, int(uid.split(":")[0])) if uid.split(":")[0].isdigit() else None
    return u if u and u.get_id() == uid else None


@login_manager.unauthorized_handler
def sem_acesso():
    return (jsonify(erro="Sua sessão terminou. Entre de novo."), 401) if request.path.startswith("/api/") else redirect("/login")


@app.route("/login", methods=["GET", "POST"])
def login():
    erro = ""
    if request.method == "POST":
        try:
            limitar("login", 10, 900)
            u = User.query.filter_by(username=request.form.get("usuario", "").strip()).first()
            if u and check_password_hash(u.password_hash, request.form.get("senha", "")):
                login_user(u, remember=bool(request.form.get("lembrar")))
                return redirect("/painel")
            erro = "Usuário ou senha incorretos."
        except Erro as e:
            erro = str(e)
    return render_template("login.html", erro=erro, c=cfg())


@app.get("/sair")
def sair():
    logout_user()
    return redirect("/")


@app.get("/painel")
@login_required
def painel():
    return render_template("painel.html", c=cfg())


# ================= API DO PAINEL =================
@app.before_request
def protege_painel():
    if request.path.startswith("/api/painel"):
        if not current_user.is_authenticated:
            return sem_acesso()
        if request.method == "POST" and request.headers.get("X-Casa") != "1":
            abort(403)


def iso(v):
    return v.isoformat() if v else None


def linha_tarifa(r):
    return {"id": r.id, "nome": r.name or "", "inicio": iso(r.start), "fim": iso(r.end), "diaria": r.nightly, "minimo": r.min_nights}


def estado():
    raiz = request.url_root.rstrip("/")
    tk = Setting.get("ical_token")
    senha_fraca = Setting.get("senha_provisoria") == "1"
    return {
        "hoje": iso(hoje()), "usuario": current_user.username, "senhaFraca": senha_fraca,
        "reservas": [{
            "id": b.id, "hospede": b.guest_id, "entrada": iso(b.check_in), "saida": iso(b.check_out), "valor": b.price_total,
            "status": b.status, "forma": b.payment_method or "", "obs": b.note or "", "origem": b.source or "direto",
            "pessoas": b.people, "mensagem": b.message or "", "ativa": ativa(b), "assinada": iso(b.signed_at) if b.signature else None,
            "link": f"{raiz}/reserva/{b.token}", "criada": iso(b.created_at)} for b in Booking.query.order_by(Booking.check_in)],
        "hospedes": [{"id": g.id, "nome": g.name, "telefone": g.phone or "", "email": g.email or "", "cpf": g.cpf or "", "rg": g.rg or "",
                      "endereco": g.address or "", "acompanhantes": g.companions or "", "obs": g.note or "", "semPromo": bool(g.no_promo), "promoEm": iso(g.promo_at)} for g in Guest.query.order_by(Guest.name)],
        "pagamentos": [{"id": p.id, "reserva": p.booking_id, "vence": iso(p.due_date), "valor": p.amount, "pago": p.status == "pago",
                        "pagoEm": iso(p.paid_date), "nota": p.note or ""} for p in Payment.query.order_by(Payment.due_date)],
        "bloqueios": [{"id": x.id, "inicio": iso(x.start), "fim": iso(x.end), "nota": x.note or ""} for x in Block.query.order_by(Block.start)],
        "tarifas": [linha_tarifa(r) for r in Rate.query.order_by(Rate.start)],
        "calendarios": [{"id": f.id, "nome": f.name, "url": f.url or "", "ultima": iso(f.last_ok), "erro": f.error or "",
                         "exportar": f"{raiz}/ical/{tk}/{f.id}.ics"} for f in Feed.query.order_by(Feed.id)],
        "externos": [{"id": e.id, "calendario": e.feed_id, "inicio": iso(e.start), "fim": iso(e.end), "texto": e.summary or ""} for e in FeedEvent.query.order_by(FeedEvent.start)],
        "fotos": [{"id": p.id, "url": foto_url(p), "legenda": p.caption or "", "visivel": bool(p.visible), "ordem": p.position} for p in Photo.query.order_by(Photo.position, Photo.id)],
        "config": cfg(), "contrato": Setting.get("contract_template"), "contratoPadrao": modelo_padrao(),
        "mensagem": Setting.get("wa_message_template"), "promoPadrao": PROMO_PADRAO, "promo": Setting.get("promo_message") or PROMO_PADRAO, "site": raiz + "/", "assinaturaLocador": bool(Setting.get("assinatura_locador")),
    }


@app.get("/api/painel/estado")
def api_estado():
    return jsonify(estado())


def achar(M, d):
    if d.get("id"):
        o = db.session.get(M, int(d["id"]))
        if not o:
            raise Erro("Esse registro não existe mais. Atualize a página.")
        return o
    o = M()
    db.session.add(o)
    return o


def periodo(d, a="inicio", z="fim", igual=False):
    s, e = dia(d.get(a)), dia(d.get(z))
    if e < s or (e == s and not igual):
        raise Erro("A data final precisa ser depois da inicial.")
    return s, e


def salvar_reserva(d):
    ci, co = periodo(d, "entrada", "saida")
    status = d.get("status") if d.get("status") in ("pendente", "confirmada", "cancelada") else "pendente"
    gid = d.get("hospede")
    g = db.session.get(Guest, int(gid)) if gid else None
    if not g:
        if not s_(d, "nome"):
            raise Erro("Informe o nome do hóspede.")
        g = Guest(name=s_(d, "nome", 120), phone=s_(d, "telefone", 50))
        db.session.add(g)
        db.session.flush()
    velha = db.session.get(Booking, int(d["id"])) if d.get("id") else None
    if status != "cancelada":
        c = conflito(ci, co, velha.id if velha else None)
        if c:
            raise Erro(f"Datas ocupadas: {c}.")
    valor = None if d.get("valor") in (None, "") else num(d.get("valor"))
    b = velha or Booking(token=secrets.token_urlsafe(18), source="direto")
    if velha and b.signature and (b.check_in, b.check_out, b.price_total, b.guest_id) != (ci, co, valor, g.id):
        # mudou o combinado: o contrato precisa de nova assinatura
        desfazer_assinatura(b)
    b.guest_id, b.check_in, b.check_out, b.price_total, b.status = g.id, ci, co, valor, status
    b.payment_method, b.note = s_(d, "forma", 30) or "PIX", s_(d, "obs", 2000)
    b.people = int(num(d.get("pessoas"))) or None
    if status == "confirmada" or not velha:
        b.hold_until = None
    db.session.add(b)
    db.session.flush()
    if status == "confirmada":
        gerar_parcelas(b)
    return b


@app.post("/api/painel/salvar/<col>")
def api_salvar(col):
    d, novo = recebe(), None
    if col == "reservas":
        with _reserva:
            novo = salvar_reserva(d)
            db.session.commit()
    elif col == "hospedes":
        if not s_(d, "nome"):
            raise Erro("Informe o nome.")
        novo = achar(Guest, d)
        novo.name, novo.phone, novo.email, novo.cpf = s_(d, "nome", 120), s_(d, "telefone", 50), s_(d, "email", 120), s_(d, "cpf", 20)
        novo.rg, novo.address, novo.companions, novo.note = s_(d, "rg", 30), s_(d, "endereco", 255), s_(d, "acompanhantes", 1500), s_(d, "obs", 2000)
    elif col == "reassinar":
        novo = db.get_or_404(Booking, int(num(d.get("id"))))
        if novo.signature:
            desfazer_assinatura(novo)
    elif col == "divulgacao":
        novo = db.get_or_404(Guest, int(num(d.get("id"))))
        if "enviado" in d:
            novo.promo_at = agora() if d["enviado"] else None
        if "semPromo" in d:
            novo.no_promo = bool(d["semPromo"])
    elif col == "pagamentos":
        if num(d.get("valor")) <= 0:
            raise Erro("Informe o valor da parcela.")
        novo = achar(Payment, d)
        if not d.get("id"):
            novo.booking_id = db.get_or_404(Booking, int(d.get("reserva") or 0)).id
        novo.due_date, novo.amount, novo.note = dia(d.get("vence")), num(d.get("valor")), s_(d, "nota")
        novo.status = "pago" if d.get("pago") else "pendente"
        novo.paid_date = (dia(d["pagoEm"]) if d.get("pagoEm") else hoje()) if d.get("pago") else None
    elif col == "bloqueios":
        s, e = periodo(d)
        novo = achar(Block, d)
        novo.start, novo.end, novo.note = s, e, s_(d, "nota")
    elif col == "tarifas":
        s, e = periodo(d, igual=True)
        if num(d.get("diaria")) <= 0:
            raise Erro("Informe o valor da diária.")
        novo = achar(Rate, d)
        novo.name, novo.start, novo.end = s_(d, "nome", 80), s, e
        novo.nightly, novo.min_nights = num(d.get("diaria")), int(num(d.get("minimo"))) or None
    elif col == "calendarios":
        url = re.sub(r"^webcal://", "https://", s_(d, "url", 2000))
        if url and not url.startswith("https://"):
            raise Erro("O link do calendário precisa começar com https://")
        novo = achar(Feed, d)
        mudou, novo.name, novo.url = novo.url != url, s_(d, "nome", 60) or "Calendário", url
        db.session.commit()
        if mudou:
            FeedEvent.query.filter_by(feed_id=novo.id).delete()
            novo.last_ok = novo.error = None
            db.session.commit()
            sincronizar(novo)
    elif col == "fotos":
        novo = achar(Photo, d) if d.get("id") else None
        if not novo:
            raise Erro("Foto não encontrada.")
        novo.caption, novo.visible, novo.position = s_(d, "legenda", 160), bool(d.get("visivel")), int(num(d.get("ordem")))
    elif col == "config":
        for k, v in d.items():
            if k in PADRAO:
                Setting.put(k, str(v if v is not None else "").strip()[:6000])
        if s_(d, "contrato", 60000):
            Setting.put("contract_template", s_(d, "contrato", 60000))
        if s_(d, "mensagem", 3000):
            Setting.put("wa_message_template", s_(d, "mensagem", 3000))
        if s_(d, "promo", 3000):
            Setting.put("promo_message", s_(d, "promo", 3000))
    else:
        abort(404)
    db.session.commit()
    return jsonify(estado=estado(), id=getattr(novo, "id", None))


TABELAS = {"reservas": Booking, "hospedes": Guest, "pagamentos": Payment, "bloqueios": Block, "tarifas": Rate,
           "calendarios": Feed, "fotos": Photo}


@app.post("/api/painel/excluir/<col>/<int:i>")
def api_excluir(col, i):
    o = db.get_or_404(TABELAS.get(col) or abort(404), i)
    if col == "hospedes" and o.bookings:
        raise Erro("Esse hóspede tem reservas. Exclua as reservas primeiro.")
    if col == "calendarios":
        FeedEvent.query.filter_by(feed_id=i).delete()
    db.session.delete(o)
    db.session.commit()
    return jsonify(estado=estado())


@app.post("/api/painel/sincronizar")
def api_sync():
    for f in Feed.query.all():
        sincronizar(f)
    return jsonify(estado=estado())


@app.get("/api/painel/contrato/<int:i>")
def api_contrato(i):
    return jsonify(texto=texto_contrato(db.get_or_404(Booking, i)))


@app.post("/api/painel/arquivo/<tipo>")
def api_arquivo(tipo):
    from PIL import Image, ImageOps
    f = request.files.get("arquivo")
    if not f:
        raise Erro("Escolha uma imagem.")
    try:
        im = ImageOps.exif_transpose(Image.open(f.stream))
        im.load()
    except Exception:
        raise Erro("Esse arquivo não é uma imagem que eu consiga abrir. Use JPG ou PNG.")
    buf = io.BytesIO()
    if tipo == "foto":
        im = im.convert("RGB")
        im.thumbnail((1800, 1800))
        im.save(buf, "JPEG", quality=84, progressive=True)  # também remove o GPS da foto
        ult = db.session.query(db.func.max(Photo.position)).scalar() or 0
        db.session.add(Photo(data=buf.getvalue(), caption="", position=ult + 1, visible=True))
    elif tipo == "assinatura":
        im = im.convert("RGBA")
        im.thumbnail((900, 400))
        im.save(buf, "PNG")
        Setting.put("assinatura_locador", base64.b64encode(buf.getvalue()).decode())
    else:
        abort(404)
    db.session.commit()
    return jsonify(estado=estado())


@app.post("/api/painel/senha")
def api_senha():
    d = recebe()
    if not check_password_hash(current_user.password_hash, str(d.get("atual") or "")):
        raise Erro("A senha atual não confere.")
    if len(str(d.get("nova") or "")) < 8:
        raise Erro("A nova senha precisa de pelo menos 8 caracteres.")
    current_user.password_hash = generate_password_hash(str(d["nova"]))
    Setting.put("senha_provisoria", "")
    db.session.commit()
    login_user(current_user._get_current_object())
    return jsonify(estado=estado())


@app.get("/painel/contrato/<int:i>.pdf")
@login_required
def painel_contrato(i):
    return pdf_contrato(db.get_or_404(Booking, i))


@app.get("/painel/recibo/<int:i>.pdf")
@login_required
def painel_recibo(i):
    b = db.get_or_404(Booking, i)
    pagos = [p for p in b.payments if p.status == "pago"]
    t = [f"Recibo da reserva nº {b.id}", "",
         f"Recebi de {b.guest.name}, CPF {b.guest.cpf or '-'}, a quantia de {reais(sum(p.amount for p in pagos))}, referente à locação "
         f"por temporada do imóvel {cfg()['imovel']}, de {br(b.check_in)} a {br(b.check_out)}.", "", "PAGAMENTOS RECEBIDOS"]
    t += [f"• {p.note or 'Parcela'}: {reais(p.amount)}, em {br(p.paid_date)}" for p in pagos] or ["• Nenhum pagamento registrado."]
    aberto = sum(p.amount for p in b.payments if p.status != "pago")
    t += ["", f"Valor total da reserva: {reais(b.price_total)}. Saldo em aberto: {reais(aberto)}.", "", f"Bertioga, {br(hoje())}.", "{assinatura_locador}"]
    return send_file(montar_pdf("Recibo", "\n".join(t), None), mimetype="application/pdf", download_name=f"recibo_reserva_{b.id}.pdf")


def celula(v):  # evita que a planilha execute texto digitado por hóspede
    v = "" if v is None else str(v)
    return "'" + v if v[:1] in "=+-@\t" and v else v


@app.get("/painel/exportar/<col>.csv")
@login_required
def exportar(col):
    e = estado()
    if col not in ("reservas", "hospedes", "pagamentos"):
        abort(404)
    nomes, reserva_ = {g["id"]: g["nome"] for g in e["hospedes"]}, {b["id"]: b for b in e["reservas"]}
    si = io.StringIO()
    w = csv.writer(si, delimiter=";")
    if col == "reservas":
        w.writerow(["nº", "hóspede", "entrada", "saída", "status", "origem", "valor"])
        w.writerows([celula(x) for x in (b["id"], nomes[b["hospede"]], b["entrada"], b["saida"], b["status"], b["origem"], b["valor"])] for b in e["reservas"])
    elif col == "hospedes":
        w.writerow(["nome", "telefone", "e-mail", "cpf", "rg", "endereço"])
        w.writerows([celula(g[k]) for k in ("nome", "telefone", "email", "cpf", "rg", "endereco")] for g in e["hospedes"])
    else:
        w.writerow(["vencimento", "hóspede", "descrição", "valor", "pago", "pago em"])
        w.writerows([celula(x) for x in (p["vence"], nomes[reserva_[p["reserva"]]["hospede"]], p["nota"], p["valor"], "sim" if p["pago"] else "não", p["pagoEm"])] for p in e["pagamentos"])
    return Response("\ufeff" + si.getvalue(), mimetype="text/csv", headers={"Content-Disposition": f"attachment; filename={col}.csv"})


@app.get("/healthz")
def healthz():
    return {"ok": True}


with app.app_context():
    iniciar()

if __name__ == "__main__":
    app.run(debug=False, port=int(os.getenv("PORT", 5000)))
