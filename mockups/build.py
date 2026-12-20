import json, pathlib
here = pathlib.Path(__file__).parent
out = here / "project"
LOGO = "/_blob/51a5edb19aeb76487e6072e67d1d9dd6"
boards, order = {}, []

def render(tpl, name, start, title, x, y, w, h, **kw):
    s = (here / tpl).read_text()
    for a, b in (("__START__", start), ("__SEC__", start), ("__TITLE__", title), ("__LOGO__", LOGO), ("__H__", str(h))):
        s = s.replace(a, b)
    (out / f"{name}.dc.html").write_text(s)
    boards[f"{name}.dc.html"] = dict(x=x, y=y, w=w, h=h, title=title, is_interactive=True, **kw)
    order.append(f"{name}.dc.html")

guest = [("Main","home","Home"),("Food","food","Order food"),("FirstTime","first","First order, asked once"),("Tent","tent","Pick a tent"),
         ("Room","room","Pick a room"),("Care","care","Talk to someone"),("Done","done","Confirmed"),("Pass","pass","My pass")]
usher = [("UsherCheckIn","checkin","Usher, check in"),("UsherDeliver","deliver","Usher, deliver"),("CareTeam","care","Care team")]
for tpl, rows, y in (("guest.tpl.html", guest, 0), ("usher.tpl.html", usher, 1324)):
    for i, (f, s, t) in enumerate(rows):
        render(tpl, f, s, t, i*470, y, 390, 844, radius=36)
render("admin.tpl.html", "Admin", "today", "Admin, today", 1490, 1324, 1440, 1000, expand="fill")
render("church.tpl.html", "ChurchHome", "", "After the event, church home", 3010, 1324, 390, 844, radius=36)
manage = [("AdminFood","food","Admin, food",1000),("AdminTents","tents","Admin, tents",1000),("AdminRooms","rooms","Admin, rooms",1000),
          ("AdminTeam","team","Admin, team and access",1060),("AdminGuests","guests","Admin, guests",1340),("AdminEvent","event","Admin, event",1000)]
for i, (f, s, t, h) in enumerate(manage):
    render("admin.tpl.html", f, s, t, (i % 3)*1520, 2744 + (i // 3)*1120, 1440, h, expand="fill")

title = lambda x, y, text, w: dict(x=x, y=y, text=text, kind="title1", maxW=w)
notes = {"t1": title(0, -260, "Guests: tap, confirm, done", 3680), "t2": title(0, 1064, "Ushers and care team", 1330),
         "t3": title(1490, 1064, "Admin", 1440), "t4": title(3010, 1064, "Afterwards", 600),
         "t5": title(0, 2484, "Admin: add, change and give access", 4480)}
(out / "canvas.json").write_text(json.dumps(dict(v=3, createdOnFiles=dict(v=1, at="2026-12-20T12:30:00Z"), title="48 hours prayer app mock-ups",
    launch=dict(view="canvas"), pages=[], boards=boards, order=order, notes=notes, designSystems=[]), indent=1))
