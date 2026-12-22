extends Node2D
## Aldeia Viva — mapa Godot ligado ao estado real.
## O motor continua em TypeScript; aqui só se desenha. Embutido na app
## (iframe mesma origem) lê `window.parent.aldeiaStateJson` a cada 0,5 s
## e desenha casas/serviços/colonos reais; cliques voltam por
## postMessage ({type:"aldeia-godot-click",kind,id}) e o arranque
## anuncia {type:"aldeia-godot-ready"}. Sem ponte (página /godot/
## isolada) mostra a fundação demo.

const W := 1152.0
const H := 648.0
const PRACA := Vector2(640, 372)
# Escala proporcional: adulto ~46px, edifícios ~120-145px de altura.
const PERSON_SCALE := 0.55
const CHILD_SCALE := 0.42
const DEMO_PERSON_SCALE := 0.62
const HOUSES := [Vector2(425, 332), Vector2(838, 324)]

const TEX_FUNDO := preload("res://assets/fundo.png")
const TEX_CASA := [preload("res://assets/casa1.png"), preload("res://assets/casa2.png")]
const TEX_ARVORES := {
	"pinheiro": preload("res://assets/pinheiro.png"),
	"oliveira": preload("res://assets/oliveira.png"),
	"frondosa": preload("res://assets/frondosa.png"),
}
const TEX_ARBUSTO := preload("res://assets/arbusto.png")
const TEX_ROCHAS := preload("res://assets/rochas.png")
const TEX_PROPS := preload("res://assets/props.png")
const TEX_VEDACAO := preload("res://assets/vedacao.png")
const TEX_TUFO := preload("res://assets/tufo.png")
const TEX_COLONOS := [
	preload("res://assets/colono_rosa.png"),
	preload("res://assets/colono_zemanel.png"),
	preload("res://assets/colono_helena.png"),
	preload("res://assets/colono_andre.png"),
]
const NAMES := ["Rosa", "Zé Manel", "Helena", "André"]
const ICONS := {
	"cafe": "☕", "padaria": "🥖", "mercado": "🧺", "escola": "🎒",
	"centro_saude": "✚", "igreja": "⛪", "oficina_grafica": "🖨",
	"pesca": "🎣", "agua": "💧", "luz": "⚡", "estacao_comboio": "🚂",
	"paragem_autocarro": "🚌", "cais": "⚓", "cemiterio": "🌿",
}

var t := 0.0
var village_name := "Valadares"
var generation_label := "1ª Gen, dia 1 ano 1"
var colonists: Array[Dictionary] = []
var scenery: Array[Dictionary] = []
var birds: Array[Dictionary] = []
var animals: Array[Dictionary] = []
var leaves: Array[Dictionary] = []
var rng := RandomNumberGenerator.new()
var font: Font

# Estado real (vazio = demo)
var real := false
var state_raw := ""
var locations: Array = []
var map_w := 64.0
var map_h := 42.0
var hour := 10
var phase := "dia"
var weather := "sol"
var biome := "costa"
var scenery_key := ""
var poll_acc := 0.0
var ready_acc := 0.0
var ready_acked := false
var people: Dictionary = {}  # id -> {name,pos,target,tex,phase,facing,status,age}

# Câmara navegável: zoom 1 = aldeia inteira encaixada no ecrã.
const ZOOM_MIN := 1.0
const ZOOM_MAX := 4.0
const CAM_MARGIN := 70.0  # folga (px do mundo) para lá das bordas
var cam_zoom := 1.0
var cam_center := Vector2(W / 2.0, H / 2.0)
# Alvo da câmara (como o mapa clássico): zoom/pinça/botões mexem no
# alvo e a vista amortiza até lá (lambda 7); arrastar responde já.
var cam_tzoom := 1.0
var cam_tcenter := Vector2(W / 2.0, H / 2.0)
var _cam_cb: JavaScriptObject
var cam_touched := false
var _touches: Dictionary = {}  # índice -> posição no ecrã
var _pinch_dist := 0.0
var _pinch_mid := Vector2.ZERO
var _press_pos := Vector2.ZERO
var _press_time := 0.0
var _press_moved := 0.0
var _mouse_down := false
var _drag_zoomed := false  # arrasto a zoom 1 aproxima uma vez (senão o pan é ~nulo)
var zoom_acc := 0.0
var _last_tap_time := -10.0
var _last_tap_pos := Vector2.ZERO

func _ready() -> void:
	# Telemóvel: 30 fps (20 em qualidade leve) chega para o mapa e
	# poupa GPU/memória — menos risco de o browser retirar o WebGL.
	if OS.has_feature("web"):
		var search := str(JavaScriptBridge.eval("window.location.search"))
		var coarse = JavaScriptBridge.eval("window.matchMedia('(pointer: coarse)').matches")
		if "quality=low" in search:
			Engine.max_fps = 20
		elif coarse == true:
			Engine.max_fps = 30
	rng.seed = 20261222
	font = ThemeDB.fallback_font
	_build_scenery()
	for i in NAMES.size():
		var home: Vector2 = HOUSES[i / 2] + Vector2(-34 + (i % 2) * 68, 26)
		colonists.append({
			"name": NAMES[i], "tex": TEX_COLONOS[i], "pos": home,
			"target": PRACA + Vector2(rng.randf_range(-90, 90), rng.randf_range(-34, 44)),
			"speed": rng.randf_range(42.0, 58.0), "phase": rng.randf() * 4.0,
			"wait": rng.randf_range(0.0, 1.6), "facing": 1.0,
		})
	animals = [
		{"kind": "cao", "center": PRACA + Vector2(120, 70), "rx": 150.0, "ry": 46.0, "speed": 0.16, "phase": 0.0},
		{"kind": "gato", "center": PRACA + Vector2(-170, 90), "rx": 110.0, "ry": 38.0, "speed": -0.11, "phase": 2.1},
		{"kind": "galinha", "center": PRACA + Vector2(40, 120), "rx": 70.0, "ry": 26.0, "speed": 0.23, "phase": 1.0},
		{"kind": "galinha", "center": PRACA + Vector2(-60, 130), "rx": 62.0, "ry": 22.0, "speed": -0.19, "phase": 3.4},
	]
	for i in 22:
		leaves.append({"pos": Vector2(rng.randf_range(0, W), rng.randf_range(0, H)),
			"phase": rng.randf() * TAU, "speed": rng.randf_range(18.0, 42.0)})
	for i in 6:
		birds.append({"pos": Vector2(rng.randf_range(0, W), rng.randf_range(36, 140)),
			"speed": rng.randf_range(34.0, 58.0), "phase": rng.randf() * TAU})
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--biome="):
			biome = arg.trim_prefix("--biome=")
			real = true
			village_name = str({"montanha": "Alto da Serra", "floresta": "Pinhal Fundo",
				"planicie": "Campo Largo"}.get(biome, "Valadares"))
			locations = [{"id": "praca", "name": "Praça da Aldeia", "type": "praca",
				"x": 28, "y": 19, "w": 8, "h": 5, "doorX": 32, "doorY": 24, "outdoor": true},
				{"id": "praia", "name": "Miradouro da Serra", "type": "praca",
				"x": 4, "y": 20, "w": 6, "h": 4, "doorX": 7, "doorY": 24, "outdoor": true},
				{"id": "casa_1", "name": "Casa", "type": "casa",
				"x": 20, "y": 14, "w": 4, "h": 3, "doorX": 22, "doorY": 17}]
			scenery_key = biome + "|" + village_name
			_build_scenery()
	if OS.has_feature("web"):
		_cam_cb = JavaScriptBridge.create_callback(_on_cam_js)
		JavaScriptBridge.get_interface("window").set("__aldeiaCam", _cam_cb)
	_poll_js_state()
	_announce_ready()
	if "--zoomtest" in OS.get_cmdline_user_args():
		cam_zoom = 2.2
		cam_tzoom = 2.2
		cam_center = PRACA
		cam_tcenter = PRACA
		cam_touched = true
		_clamp_cam()
	if "--capture" in OS.get_cmdline_user_args():
		for i in 110:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png("/tmp/godot-arte.png")
		get_tree().quit()

func _poll_capture() -> void:
	if not OS.has_feature("web"):
		return
	var want = JavaScriptBridge.eval("window.__aldeiaCapture ? (window.__aldeiaCapture=false,true) : false")
	if want != true:
		return
	await get_tree().process_frame
	var img := get_viewport().get_texture().get_image()
	if img == null or img.is_empty():
		return
	img.resize(480, int(480.0 * img.get_height() / maxf(1.0, img.get_width())))
	var b64 := Marshalls.raw_to_base64(img.save_png_to_buffer())
	JavaScriptBridge.eval("window.parent.postMessage({type:'aldeia-godot-photo',dataUrl:%s}, window.location.origin)" % JSON.stringify("data:image/png;base64," + b64))

func _on_cam_js(args: Array) -> void:
	# Canal direto app -> Godot (callback JS registado no arranque):
	# botões/arrasto/pinça do overlay DOM chegam sem esperar por poll.
	if args.size() > 0:
		_apply_cam_cmd(str(args[0]))

func _drain_cam_queue() -> void:
	# Reserva: se o callback não registou, a app empilha comandos em
	# window.__aldeiaCamQueue e drenamos a cada frame.
	if not OS.has_feature("web"):
		return
	var raw = JavaScriptBridge.eval(
		"window.__aldeiaCamQueue && window.__aldeiaCamQueue.length ? JSON.stringify(window.__aldeiaCamQueue.splice(0)) : ''")
	if raw == null or str(raw) == "":
		return
	var cmds = JSON.parse_string(str(raw))
	if cmds is Array:
		for c in cmds:
			_apply_cam_cmd(str(c))

func _apply_cam_cmd(raw: String) -> void:
	# Comandos do overlay DOM (navegação como o mapa clássico, com
	# Pointer Events na app): ["pan",dx,dy,w,h] ["zoom",x,y,f,w,h]
	# ["reset"] ["tap",x,y,w,h] ["dbl",x,y,w,h] — px CSS do wrap.
	var cmd = JSON.parse_string(raw)
	if not (cmd is Array) or cmd.is_empty():
		return
	var vp := get_viewport_rect().size
	match str(cmd[0]):
		"reset":
			cam_tzoom = ZOOM_MIN
			cam_tcenter = Vector2(W / 2.0, H / 2.0)
			_clamp_cam()
			cam_touched = true
		"pan", "zoom", "tap", "dbl":
			if cmd.size() < 5:
				return
			var k := vp.x / maxf(1.0, float(cmd[4 if str(cmd[0]) == "zoom" else 3]))
			if str(cmd[0]) == "pan":
				_pan_by(Vector2(float(cmd[1]), float(cmd[2])) * k)
			elif str(cmd[0]) == "zoom":
				_zoom_at(Vector2(float(cmd[1]), float(cmd[2])) * k, float(cmd[3]))
			elif str(cmd[0]) == "tap":
				_select_at(Vector2(float(cmd[1]), float(cmd[2])) * k)
			else:
				var at := Vector2(float(cmd[1]), float(cmd[2])) * k
				_zoom_at(at, 2.2 / cam_tzoom if cam_tzoom < 1.6 else ZOOM_MIN / cam_tzoom)
	queue_redraw()

func _poll_zoom_cmd() -> void:
	# Compatibilidade: variável antiga dos botões (poll 0,12 s).
	if not OS.has_feature("web"):
		return
	var cmd = JavaScriptBridge.eval(
		"window.__aldeiaZoomCmd ? (function(c){window.__aldeiaZoomCmd='';return c})(window.__aldeiaZoomCmd) : ''")
	var center := get_viewport_rect().size / 2.0
	match str(cmd):
		"in":
			_zoom_at(center, 1.45)
		"out":
			_zoom_at(center, 1.0 / 1.45)
		"reset":
			_apply_cam_cmd('["reset"]')

func _announce_ready() -> void:
	# Repete até a app confirmar (__aldeiaReadyAck): um único postMessage
	# perdido (listener ainda a montar, iframe recarregado) deixava o
	# mapa invisível até ao timeout, mesmo a correr bem.
	if OS.has_feature("web"):
		var ack = JavaScriptBridge.eval("window.__aldeiaReadyAck === true")
		if ack == true:
			ready_acked = true
			return
		JavaScriptBridge.eval(
			"window.parent.postMessage({type:'aldeia-godot-ready'}, window.location.origin)")

func _add(tex: Texture2D, pos: Vector2, scale := 1.0, sway := 0.0) -> void:
	scenery.append({"tex": tex, "pos": pos, "scale": scale, "sway": sway,
		"phase": rng.randf() * TAU})

func _build_scenery() -> void:
	# Cenário próprio de cada bioma (e semente por aldeia): visitar uma
	# aldeia de montanha/floresta/planície não pode parecer a costa.
	scenery.clear()
	var local := RandomNumberGenerator.new()
	local.seed = absi((biome + "|" + village_name).hash()) + 20261222
	var min_x := 250.0 if biome == "costa" else 36.0
	var trees: Array = []
	match biome:
		"floresta":
			# pinhal denso a ocidente e a norte, clareira no meio
			for i in 46:
				trees.append(["pinheiro", Vector2(local.randf_range(30, 300), local.randf_range(80, H - 20)), local.randf_range(0.62, 0.95)])
			for i in 22:
				trees.append(["pinheiro", Vector2(local.randf_range(300, W - 30), local.randf_range(64, 170)), local.randf_range(0.55, 0.85)])
			for i in 8:
				trees.append(["frondosa", Vector2(local.randf_range(340, W - 40), local.randf_range(180, H - 30)), local.randf_range(0.55, 0.8)])
		"montanha":
			for i in 14:
				trees.append(["pinheiro", Vector2(local.randf_range(40, W - 40), local.randf_range(150, H - 30)), local.randf_range(0.5, 0.78)])
			for i in 5:
				trees.append(["frondosa", Vector2(local.randf_range(200, W - 60), local.randf_range(240, H - 40)), local.randf_range(0.5, 0.7)])
		"planicie":
			for i in 16:
				trees.append(["oliveira", Vector2(local.randf_range(50, W - 50), local.randf_range(90, H - 30)), local.randf_range(0.55, 0.8)])
			for i in 4:
				trees.append(["frondosa", Vector2(local.randf_range(200, W - 80), local.randf_range(160, H - 60)), local.randf_range(0.6, 0.8)])
		_:
			for i in 6:
				trees.append(["pinheiro", Vector2(local.randf_range(260, W - 40), local.randf_range(90, H - 30)), local.randf_range(0.6, 0.8)])
			for i in 6:
				trees.append(["frondosa", Vector2(local.randf_range(320, W - 60), local.randf_range(110, H - 40)), local.randf_range(0.58, 0.78)])
			for i in 4:
				trees.append(["oliveira", Vector2(local.randf_range(420, W - 40), local.randf_range(120, H - 30)), local.randf_range(0.55, 0.72)])
	for tr in trees:
		if Vector2(tr[1]).distance_to(PRACA) > 165.0:
			_add(TEX_ARVORES[tr[0]], tr[1], tr[2], 0.014)
	_add(TEX_PROPS, Vector2(552, 322), 0.9)
	_add(TEX_PROPS, Vector2(724, 316), 0.8)
	var fences := 6 if biome == "montanha" else 4 if biome == "planicie" else 2
	for i in fences:
		_add(TEX_VEDACAO, Vector2(local.randf_range(min_x + 80, W - 120), local.randf_range(300, H - 60)), local.randf_range(0.9, 1.1))
	var rocks := 10 if biome == "montanha" else 3 if biome == "floresta" else 2
	for i in rocks:
		_add(TEX_ROCHAS, Vector2(local.randf_range(min_x, W - 40), local.randf_range(120, H - 30)), local.randf_range(0.8, 1.25))
	for i in 8:
		var p := Vector2(local.randf_range(min_x, W - 40), local.randf_range(90, H - 24))
		if p.distance_to(PRACA) > 150.0:
			_add(TEX_ARBUSTO, p, local.randf_range(0.8, 1.15), 0.02)
	for i in 34:
		var p := Vector2(local.randf_range(min_x, W - 24), local.randf_range(70, H - 16))
		if p.distance_to(PRACA) > 185.0:
			_add(TEX_TUFO, p, local.randf_range(0.7, 1.15), 0.05)
	# casas da demo: marcadas para não aparecerem com estado real
	_add(TEX_CASA[0], HOUSES[0], 0.98)
	scenery[-1]["demo_only"] = true
	_add(TEX_CASA[1], HOUSES[1], 0.98)
	scenery[-1]["demo_only"] = true

func _poll_js_state() -> void:
	if not OS.has_feature("web"):
		return
	# Visita a vizinha lê outra chave (?state=visit), para nunca
	# trocar o mapa da aldeia própria por baixo do modal.
	var key := "aldeiaVisitStateJson" if "state=visit" in str(JavaScriptBridge.eval("window.location.search")) else "aldeiaStateJson"
	var raw = JavaScriptBridge.eval(
		"(window.parent && window.parent.%s) || window.%s || ''" % [key, key])
	if raw == null or str(raw) == "" or str(raw) == state_raw:
		return
	var parsed = JSON.parse_string(str(raw))
	if not (parsed is Dictionary) or not parsed.has("locations"):
		return
	state_raw = str(raw)
	real = true
	village_name = str(parsed.get("name", village_name))
	generation_label = str(parsed.get("generation", generation_label))
	hour = int(parsed.get("hour", hour))
	phase = str(parsed.get("phase", phase))
	weather = str(parsed.get("weather", weather))
	biome = str(parsed.get("biome", biome))
	if biome not in ["costa", "montanha", "planicie", "floresta"]:
		biome = "costa"
	var key_now := biome + "|" + village_name
	if key_now != scenery_key:
		scenery_key = key_now
		_build_scenery()
	map_w = maxf(1.0, float(parsed.get("mapWidth", 64)))
	map_h = maxf(1.0, float(parsed.get("mapHeight", 42)))
	locations = parsed.get("locations", [])
	_sync_people(parsed.get("residents", []))

func _grid(gx: float, gy: float) -> Vector2:
	return Vector2(gx / map_w * W, gy / map_h * H)

func _sync_people(residents: Array) -> void:
	var seen := {}
	for r in residents:
		if not (r is Dictionary):
			continue
		var id := str(r.get("id", ""))
		if id == "":
			continue
		seen[id] = true
		var target := _grid(float(r.get("x", 0)), float(r.get("y", 0)))
		if people.has(id):
			people[id]["target"] = target
			people[id]["name"] = str(r.get("name", people[id]["name"]))
			people[id]["status"] = str(r.get("status", "none"))
			people[id]["president"] = bool(r.get("president", false))
		else:
			var h := absi(id.hash())
			var female := str(r.get("gender", "")) == "F"
			var tex: Texture2D = TEX_COLONOS[[0, 2][h % 2] if female else [1, 3][h % 2]]
			people[id] = {
				"name": str(r.get("name", "")), "tex": tex,
				"pos": target, "target": target, "phase": rng.randf() * 4.0,
				"facing": 1.0, "status": str(r.get("status", "none")),
				"age": int(r.get("age", 30)), "president": bool(r.get("president", false)),
				"wander_phase": rng.randf() * TAU,
			}
	for id in people.keys():
		if not seen.has(id):
			people.erase(id)

func _process(delta: float) -> void:
	t += delta
	poll_acc += delta
	if not ready_acked:
		ready_acc += delta
		if ready_acc >= 1.0:
			ready_acc = 0.0
			_announce_ready()
	if poll_acc >= 0.5:
		poll_acc = 0.0
		_poll_js_state()
		_poll_capture()
	_drain_cam_queue()
	# Amortecimento como o clássico (damp lambda 7): zoom suave.
	var damp_k := 1.0 - exp(-7.0 * delta)
	cam_zoom = lerpf(cam_zoom, cam_tzoom, damp_k)
	cam_center = cam_center.lerp(cam_tcenter, damp_k)
	zoom_acc += delta
	if zoom_acc >= 0.12:
		zoom_acc = 0.0
		_poll_zoom_cmd()
	if real:
		for id in people:
			var c: Dictionary = people[id]
			var anchor: Vector2 = c["target"]
			var sleeping := str(c.get("status", "")) == "sleeping"
			# Vida ambiente: acordado passeia em volta do sitio da simulacao
			# (Lissajous continuo, bem visivel); longe, caminha ate la.
			var wander := Vector2.ZERO
			if not sleeping:
				var ph := float(c.get("wander_phase", 0.0))
				wander = Vector2(sin(t * 0.55 + ph) * 30.0, sin(t * 0.83 + ph * 1.7) * 15.0)
			var goal: Vector2 = anchor + wander
			var to_goal: Vector2 = goal - c["pos"]
			var dist := to_goal.length()
			if dist > 2.0:
				var speed := 62.0 if dist > 60.0 else 26.0
				c["pos"] += to_goal.normalized() * minf(dist, speed * delta)
				c["phase"] += delta * 7.0
				if absf(to_goal.x) > 3.0:
					c["facing"] = signf(to_goal.x)
				c["moving"] = not sleeping
			else:
				c["moving"] = false
	else:
		for c in colonists:
			if c["wait"] > 0.0:
				c["wait"] -= delta
				continue
			var to_target: Vector2 = c["target"] - c["pos"]
			if to_target.length() < 7.0:
				var spots := [PRACA, HOUSES[0] + Vector2(0, 44), HOUSES[1] + Vector2(0, 44),
					Vector2(330, 452), Vector2(920, 478), Vector2(640, 540)]
				c["target"] = spots[rng.randi() % spots.size()] + Vector2(
					rng.randf_range(-70, 70), rng.randf_range(-24, 34))
				c["wait"] = rng.randf_range(1.2, 4.5)
			else:
				c["pos"] += to_target.normalized() * c["speed"] * delta
				c["phase"] += delta * 6.4
				if absf(to_target.x) > 4.0:
					c["facing"] = signf(to_target.x)
	for b in birds:
		b["pos"].x += b["speed"] * delta
		b["pos"].y += sin(t * 1.8 + b["phase"]) * 11.0 * delta
		if b["pos"].x > W + 40.0:
			b["pos"] = Vector2(-40, rng.randf_range(36, 140))
	for lf in leaves:
		lf["pos"].x += lf["speed"] * delta
		lf["pos"].y += (14.0 + sin(t * 2.2 + lf["phase"]) * 16.0) * delta
		if lf["pos"].x > W + 12.0 or lf["pos"].y > H + 12.0:
			lf["pos"] = Vector2(-10, rng.randf_range(0, H * 0.7))
	queue_redraw()

func _fit_scale() -> float:
	var size := get_viewport_rect().size
	return minf(size.x / W, size.y / H)

func _view() -> Array:
	var size := get_viewport_rect().size
	var s := _fit_scale() * cam_zoom
	return [s, size / 2.0 - cam_center * s]

func _screen_to_world(at: Vector2) -> Vector2:
	var v := _view()
	return (at - v[1]) / v[0]

func _clamp_cam() -> void:
	cam_tzoom = clampf(cam_tzoom, ZOOM_MIN, ZOOM_MAX)
	var size := get_viewport_rect().size
	var vis := size / (_fit_scale() * cam_tzoom)
	if vis.x >= W + CAM_MARGIN * 2.0:
		cam_tcenter.x = W / 2.0
	else:
		cam_tcenter.x = clampf(cam_tcenter.x, vis.x / 2.0 - CAM_MARGIN,
			W - vis.x / 2.0 + CAM_MARGIN)
	if vis.y >= H + CAM_MARGIN * 2.0:
		cam_tcenter.y = H / 2.0
	else:
		cam_tcenter.y = clampf(cam_tcenter.y, vis.y / 2.0 - CAM_MARGIN,
			H - vis.y / 2.0 + CAM_MARGIN)

func _zoom_at(at: Vector2, factor: float) -> void:
	# Zoom suave centrado no ponto (clássico): mexe só no alvo.
	var size := get_viewport_rect().size
	var s_old := _fit_scale() * cam_tzoom
	var before := (at - (size / 2.0 - cam_tcenter * s_old)) / s_old
	cam_tzoom = clampf(cam_tzoom * factor, ZOOM_MIN, ZOOM_MAX)
	var s := _fit_scale() * cam_tzoom
	cam_tcenter = before - (at - size / 2.0) / s
	_clamp_cam()
	cam_touched = true
	queue_redraw()

func _pan_by(screen_delta: Vector2) -> void:
	# Arrastar responde já (clássico): alvo e vista juntos.
	var s := _fit_scale() * cam_tzoom
	cam_tcenter -= screen_delta / s
	_clamp_cam()
	cam_center = cam_tcenter
	cam_zoom = cam_tzoom
	cam_touched = true
	queue_redraw()

func _begin_press(at: Vector2) -> void:
	_press_pos = at
	_press_time = t
	_press_moved = 0.0
	_drag_zoomed = false

func _drag_pan(relative: Vector2) -> void:
	_pan_by(relative)

func _end_press(at: Vector2) -> void:
	# Toque/clique curto e quase sem mexer = selecionar; arrastar = navegar.
	if _press_moved > 14.0 or t - _press_time > 0.6:
		return
	if t - _last_tap_time < 0.35 and at.distance_to(_last_tap_pos) < 48.0:
		_last_tap_time = -10.0
		_zoom_at(at, 2.2 / cam_tzoom if cam_tzoom < 1.6 else ZOOM_MIN / cam_tzoom)
		return
	_last_tap_time = t
	_last_tap_pos = at
	_select_at(at)

func _input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_UP:
			_zoom_at(mb.position, pow(1.13, maxf(mb.factor, 1.0)))
		elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_zoom_at(mb.position, pow(1.0 / 1.13, maxf(mb.factor, 1.0)))
		elif mb.button_index == MOUSE_BUTTON_LEFT:
			if mb.pressed:
				_mouse_down = true
				_begin_press(mb.position)
				Input.set_default_cursor_shape(Input.CURSOR_DRAG)
			elif _mouse_down:
				_mouse_down = false
				Input.set_default_cursor_shape(Input.CURSOR_ARROW)
				_end_press(mb.position)
	elif event is InputEventMouseMotion and _mouse_down:
		var mm := event as InputEventMouseMotion
		_press_moved += mm.relative.length()
		if _press_moved > 6.0:
			_drag_pan(mm.relative)
	elif event is InputEventScreenTouch:
		var st := event as InputEventScreenTouch
		if st.pressed:
			_touches[st.index] = st.position
			if _touches.size() == 1:
				_begin_press(st.position)
			elif _touches.size() == 2:
				var pts: Array = _touches.values()
				_pinch_dist = pts[0].distance_to(pts[1])
				_pinch_mid = (pts[0] + pts[1]) / 2.0
				_press_moved = 999.0  # pinça nunca seleciona
		else:
			var was_single := _touches.size() == 1
			_touches.erase(st.index)
			if was_single:
				_end_press(st.position)
			elif _touches.size() == 1:
				# sobrou um dedo da pinça: recomeça o arrasto sem selecionar
				_begin_press(_touches.values()[0])
				_press_moved = 999.0
	elif event is InputEventScreenDrag:
		var sd := event as InputEventScreenDrag
		_touches[sd.index] = sd.position
		if _touches.size() == 1:
			_press_moved += sd.relative.length()
			if _press_moved > 6.0:
				_drag_pan(sd.relative)
		elif _touches.size() == 2:
			var pts: Array = _touches.values()
			var dist: float = pts[0].distance_to(pts[1])
			var mid: Vector2 = (pts[0] + pts[1]) / 2.0
			if _pinch_dist > 1.0:
				_zoom_at(mid, dist / _pinch_dist)
			_pan_by(mid - _pinch_mid)
			_pinch_dist = dist
			_pinch_mid = mid
	elif event is InputEventMagnifyGesture:
		var mg := event as InputEventMagnifyGesture
		_zoom_at(mg.position, mg.factor)
	elif event is InputEventPanGesture:
		var pg := event as InputEventPanGesture
		_pan_by(-pg.delta)
	elif event is InputEventKey and event.pressed:
		var center := get_viewport_rect().size / 2.0
		match (event as InputEventKey).keycode:
			KEY_EQUAL, KEY_KP_ADD:
				_zoom_at(center, 1.25)
			KEY_MINUS, KEY_KP_SUBTRACT:
				_zoom_at(center, 0.8)
			KEY_0, KEY_KP_0:
				cam_tzoom = ZOOM_MIN
				cam_tcenter = Vector2(W / 2.0, H / 2.0)
				_clamp_cam()
				queue_redraw()
			KEY_LEFT:
				_pan_by(Vector2(60, 0))
			KEY_RIGHT:
				_pan_by(Vector2(-60, 0))
			KEY_UP:
				_pan_by(Vector2(0, 60))
			KEY_DOWN:
				_pan_by(Vector2(0, -60))

func _select_at(at: Vector2) -> void:
	if not real or not OS.has_feature("web"):
		return
	var p := _screen_to_world(at)
	# residentes primeiro (alvo pequeno), depois edifícios
	for id in people:
		if p.distance_to(people[id]["pos"] + Vector2(0, -24)) < 38.0:
			_post_click("resident", id)
			return
	for l in locations:
		if not (l is Dictionary):
			continue
		var r := Rect2(_grid(float(l["x"]), float(l["y"])),
			_grid(float(l["w"]), float(l["h"])))
		if r.grow(6).has_point(p):
			_post_click("location", str(l["id"]))
			return

func _post_click(kind: String, id: String) -> void:
	JavaScriptBridge.eval(
		"window.parent.postMessage({type:'aldeia-godot-click',kind:%s,id:%s}, window.location.origin)"
		% [JSON.stringify(kind), JSON.stringify(id)])

func _draw() -> void:
	var v := _view()
	draw_rect(Rect2(Vector2.ZERO, get_viewport_rect().size), Color(0.45, 0.62, 0.42))
	draw_set_transform(v[1], 0.0, Vector2(v[0], v[0]))
	if real:
		_draw_real()
	else:
		draw_texture(TEX_FUNDO, Vector2.ZERO)
		_draw_sea()
		_draw_items(colonists)
	_draw_smoke()
	_draw_leaves()
	_draw_birds()
	_draw_cloud_shadows()
	# Véu de luz/chuva/cabeçalho em espaço de ecrã: não escalam com o zoom.
	draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
	var vp := get_viewport_rect().size
	if real and (phase == "noite" or phase == "madrugada"):
		draw_rect(Rect2(Vector2.ZERO, vp), Color(0.05, 0.08, 0.22, 0.42))
	elif real and phase == "por_do_sol":
		draw_rect(Rect2(Vector2.ZERO, vp), Color(0.98, 0.55, 0.25, 0.14))
	else:
		draw_rect(Rect2(Vector2.ZERO, vp), Color(1.0, 0.86, 0.62, 0.055))
	if real and (weather == "chuva" or weather == "temporal"):
		for i in 90:
			var x := fmod(i * 137.0 + t * 260.0, vp.x)
			var y := fmod(i * 89.0 + t * 420.0, vp.y)
			draw_line(Vector2(x, y), Vector2(x - 4, y + 14), Color(0.8, 0.9, 1, 0.35), 1.6)
	var bar_h := clampf(vp.y * 0.085, 30.0, 46.0)
	draw_rect(Rect2(0, 0, vp.x, bar_h), Color(0.10, 0.14, 0.12, 0.55))
	var biome_label: String = {"costa": "Costa", "montanha": "Montanha",
		"planicie": "Planície", "floresta": "Floresta"}.get(biome, "")
	var head := "%s  ·  %s  ·  %s" % [village_name, biome_label, generation_label]
	if real:
		head += "  ·  %02dh" % hour
	draw_string(font, Vector2(14, bar_h * 0.68), head,
		HORIZONTAL_ALIGNMENT_LEFT, -1, int(bar_h * 0.46), Color(1, 0.98, 0.92))
	if not cam_touched:
		var hint := "Arrasta para navegar · pinça, roda ou botões +/− para zoom"
		var hw := font.get_string_size(hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 14).x
		var hp := Vector2((vp.x - hw) / 2.0, vp.y - 14.0)
		draw_rect(Rect2(hp + Vector2(-10, -18), Vector2(hw + 20, 26)),
			Color(0.10, 0.14, 0.12, 0.55))
		draw_string(font, hp, hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 14,
			Color(1, 0.98, 0.92, 0.95))

func _draw_real() -> void:
	_draw_biome_terrain()
	# caminhos de terra da praça às portas
	var praca_door := PRACA
	for l in locations:
		if l is Dictionary and str(l.get("type", "")) == "praca":
			praca_door = _grid(float(l["doorX"]), float(l["doorY"]))
	for l in locations:
		if not (l is Dictionary) or bool(l.get("outdoor", false)):
			continue
		var door := _grid(float(l["doorX"]), float(l["doorY"]))
		draw_line(praca_door, door, Color(0.82, 0.74, 0.58, 0.55), 7.0, true)
	# edifícios + cenário + pessoas por profundidade
	var items: Array[Dictionary] = []
	for it in scenery:
		if not it.get("demo_only", false):
			items.append(it)
	for l in locations:
		if l is Dictionary:
			var base := _grid(float(l["x"]) + float(l["w"]) / 2.0,
				float(l["y"]) + float(l["h"]))
			items.append({"loc": l, "pos": base})
	for id in people:
		items.append({"person": people[id], "pos": people[id]["pos"]})
	if phase != "noite" and phase != "madrugada":
		for a in animals:
			items.append({"animal": a, "pos": _animal_pos(a)})
	items.sort_custom(func(a, b): return a["pos"].y < b["pos"].y)
	for it in items:
		if it.has("person"):
			_draw_person(it["person"])
		elif it.has("animal"):
			_draw_animal(it["animal"])
		elif it.has("loc"):
			_draw_location(it["loc"])
		else:
			_draw_sprite(it)

func _draw_biome_terrain() -> void:
	# Paisagem própria de cada bioma: mar só na costa.
	var ground := Color(0.56, 0.72, 0.47)
	match biome:
		"floresta": ground = Color(0.34, 0.55, 0.34)
		"montanha": ground = Color(0.58, 0.64, 0.48)
		"planicie": ground = Color(0.76, 0.76, 0.46)
	draw_rect(Rect2(0, 0, W, H), ground)
	for i in 26:
		var p := Vector2(fmod(i * 211.0, W), fmod(i * 149.0, H))
		draw_circle(p, 60.0 + fmod(i * 37.0, 70.0), Color(1, 1, 1, 0.045))
	match biome:
		"costa":
			draw_rect(Rect2(0, 0, W * 0.13, H), Color(0.18, 0.52, 0.66))
			draw_rect(Rect2(W * 0.13, 0, W * 0.07, H), Color(0.92, 0.85, 0.68))
			_draw_sea()
		"montanha":
			# cordilheira a norte com picos nevados + pastos
			for i in 7:
				var bx := i * 175.0 - 60.0
				var peak := Vector2(bx + 95.0, 34.0 + fmod(i * 53.0, 46.0))
				draw_colored_polygon(PackedVector2Array([
					Vector2(bx, 205), peak, Vector2(bx + 205, 205)]),
					Color(0.46, 0.52, 0.52))
				draw_colored_polygon(PackedVector2Array([
					peak + Vector2(-26, 34), peak, peak + Vector2(26, 34),
					peak + Vector2(8, 24), peak + Vector2(-6, 30)]),
					Color(0.96, 0.98, 0.99))
			for i in 6:
				draw_rect(Rect2(fmod(i * 331.0, W - 260), 250 + fmod(i * 197.0, H - 330), 230, 92),
					Color(0.66, 0.74, 0.46, 0.5))
		"floresta":
			# chão do bosque: manchas escuras e clareira clara ao centro
			for i in 18:
				var p := Vector2(fmod(i * 167.0, W), fmod(i * 241.0, H))
				draw_circle(p, 70.0 + fmod(i * 41.0, 80.0), Color(0.16, 0.34, 0.20, 0.20))
			draw_circle(PRACA, 250.0, Color(0.62, 0.78, 0.48, 0.35))
		"planicie":
			# searas: faixas de campos dourados e verdes
			var cols := [Color(0.85, 0.74, 0.38, 0.55), Color(0.58, 0.72, 0.36, 0.5),
				Color(0.78, 0.66, 0.34, 0.5), Color(0.66, 0.76, 0.42, 0.5)]
			for i in 8:
				var fx := fmod(i * 293.0, W - 300)
				var fy := 70.0 + fmod(i * 181.0, H - 220)
				draw_rect(Rect2(fx, fy, 290, 118), cols[i % 4])
				for k in 6:
					draw_line(Vector2(fx + 8, fy + 14 + k * 18), Vector2(fx + 282, fy + 14 + k * 18),
						Color(0.45, 0.40, 0.20, 0.25), 2.0)

func _draw_location(l: Dictionary) -> void:
	var top_left := _grid(float(l["x"]), float(l["y"]))
	var size := _grid(float(l["w"]), float(l["h"]))
	var rect := Rect2(top_left, size)
	var type := str(l.get("type", ""))
	if biome != "costa" and type in ["praia", "pesca", "cais"]:
		return
	if type == "praia" or type == "pesca":
		return
	if str(l.get("id", "")) == "praia" and biome != "costa":
		# Miradouro / Clareira / Largo da Feira: terraço do bioma,
		# não uma segunda praça com fonte.
		var tone := Color(0.72, 0.68, 0.60)
		if biome == "floresta": tone = Color(0.55, 0.72, 0.44)
		elif biome == "planicie": tone = Color(0.86, 0.76, 0.52)
		draw_rect(rect, tone)
		draw_rect(rect, Color(0.45, 0.42, 0.34), false, 3.0)
		_label(str(l["name"]), rect.get_center() + Vector2(0, -size.y / 2.0 - 8))
		return
	if type == "praca":
		draw_rect(rect, Color(0.88, 0.82, 0.70))
		draw_rect(rect, Color(0.55, 0.48, 0.38), false, 3.0)
		for i in int(size.x / 26.0):
			draw_line(top_left + Vector2(i * 26, 0), top_left + Vector2(i * 26, size.y),
				Color(0.6, 0.53, 0.42, 0.5), 1.5)
		draw_circle(rect.get_center(), 16.0, Color(0.45, 0.70, 0.82))
		for k in 3:
			var rr := 5.0 + fmod(t * 9.0 + k * 5.0, 13.0)
			draw_arc(rect.get_center(), rr, 0, TAU, 24, Color(0.9, 0.97, 1, 0.55), 1.8, true)
		var flag_base := rect.get_center() + Vector2(-rect.size.x * 0.38, 6)
		draw_line(flag_base, flag_base + Vector2(0, -58), Color(0.4, 0.32, 0.24), 3.0, true)
		var wave := sin(t * 5.0) * 4.0
		draw_colored_polygon(PackedVector2Array([flag_base + Vector2(0, -58), flag_base + Vector2(30, -52 + wave), flag_base + Vector2(0, -44)]), Color(0.18, 0.55, 0.34))
		_label(str(l["name"]), rect.get_center() + Vector2(0, -size.y / 2.0 - 8))
		return
	if type == "casa" and str(l.get("housingKind", "")) == "apartamentos":
		_draw_apartments(l, rect)
		return
	if type == "casa":
		var tex: Texture2D = TEX_CASA[absi(str(l["id"]).hash()) % 2]
		var s := clampf(size.x / 118.0, 0.60, 0.82)
		var ts := tex.get_size() * s
		var base := Vector2(rect.get_center().x, rect.end.y)
		draw_texture_rect(tex, Rect2(base.x - ts.x / 2, base.y - ts.y, ts.x, ts.y), false)
		return
	# serviço/edifício: fachada, telhado, porta, janelas, letreiro
	var facade := Color(0.96, 0.92, 0.84)
	if l.get("facade") != null and str(l["facade"]).begins_with("#"):
		facade = Color.html(str(l["facade"]))
	# edifício visual maior que a pegada na grelha, ancorado na base
	var vw := maxf(size.x * 1.55, 132.0)
	var vh := maxf(size.y * 1.95, 112.0)
	var vtop := Vector2(rect.get_center().x - vw / 2.0, rect.end.y - vh)
	var body := Rect2(vtop + Vector2(4, vh * 0.30), Vector2(vw - 8, vh * 0.70))
	draw_rect(body.grow(2), Color(0, 0, 0, 0.12))
	draw_rect(body, facade)
	var roof := PackedVector2Array([
		vtop + Vector2(-4, vh * 0.34),
		vtop + Vector2(vw / 2, -vh * 0.06),
		vtop + Vector2(vw + 4, vh * 0.34)])
	draw_colored_polygon(roof, Color(0.72, 0.32, 0.20))
	var door := Rect2(rect.get_center().x - 13, rect.end.y - 50, 26, 50)
	draw_rect(door, Color(0.38, 0.24, 0.14))
	var night := phase == "noite" or phase == "madrugada"
	for wx in [body.position.x + 14, body.end.x - 38]:
		draw_rect(Rect2(wx, body.position.y + 16, 24, 28),
			Color(1, 0.82, 0.45) if night else Color(0.62, 0.78, 0.86))
	var icon: String = ICONS.get(type, "🏠")
	_label("%s %s" % [icon, str(l["name"])], Vector2(rect.get_center().x, vtop.y - vh * 0.06 - 14))
	if l.get("open") != null:
		draw_circle(Vector2(body.end.x - 4, vtop.y - vh * 0.06 - 18), 6.0,
			Color(0.18, 0.62, 0.27) if bool(l["open"]) else Color(0.79, 0.16, 0.16))

func _draw_apartments(l: Dictionary, rect: Rect2) -> void:
	# Prédio de apartamentos: mesmo lote, cresce em altura — pisos,
	# varandas e janelas em grelha, cobertura plana, entrada comum.
	var floors := maxi(2, int(l.get("floors", 4)))
	var facade := Color(0.96, 0.93, 0.87)
	if l.get("facade") != null and str(l["facade"]).begins_with("#"):
		facade = Color.html(str(l["facade"]))
	var tall := Rect2(rect.position + Vector2(2, -rect.size.y * 0.55),
		Vector2(rect.size.x - 4, rect.size.y * 1.55))
	draw_rect(tall.grow(3), Color(0, 0, 0, 0.14))
	draw_rect(tall, facade)
	draw_rect(Rect2(tall.position + Vector2(tall.size.x - 12, 0), Vector2(12, tall.size.y)),
		facade.darkened(0.16))
	draw_rect(Rect2(tall.position - Vector2(3, 7), Vector2(tall.size.x + 6, 9)),
		Color(0.65, 0.30, 0.18))
	var night := phase == "noite" or phase == "madrugada"
	var floor_h := tall.size.y / float(floors)
	for f in floors:
		var y := tall.position.y + f * floor_h
		draw_line(Vector2(tall.position.x, y + floor_h - 2),
			Vector2(tall.end.x, y + floor_h - 2), Color(0.45, 0.38, 0.30, 0.45), 2.0)
		for c in 3:
			var cx := tall.position.x + tall.size.x * (float(c) + 0.5) / 3.0
			var lit := night and (f + c) % 2 == 0
			var win := Rect2(cx - 10, y + 6, 20, maxf(12.0, floor_h - 16))
			draw_rect(win, Color(1, 0.82, 0.45) if lit else Color(0.62, 0.78, 0.86))
			draw_rect(win, Color(0.35, 0.30, 0.26), false, 1.6)
			draw_line(Vector2(cx, win.position.y), Vector2(cx, win.end.y),
				Color(0.35, 0.30, 0.26), 1.4)
			draw_rect(Rect2(cx - 14, y + floor_h - 9, 28, 3), Color(0.30, 0.34, 0.38, 0.85))
			for b in range(-12, 13, 6):
				draw_rect(Rect2(cx + b, y + floor_h - 16, 2, 7), Color(0.30, 0.34, 0.38, 0.8))
	var door := Rect2(rect.get_center().x - 10, rect.end.y - 38, 20, 38)
	draw_rect(door, Color(0.36, 0.24, 0.16))
	draw_rect(Rect2(door.position + Vector2(4, 5), Vector2(12, 12)),
		Color(1, 0.88, 0.58) if night else Color(0.70, 0.83, 0.90))
	_label("🏢 %s" % str(l["name"]), Vector2(rect.get_center().x, tall.position.y - 16))

func _label(text: String, center: Vector2) -> void:
	var tw := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, 16).x
	var p := center - Vector2(tw / 2 + 8, 20)
	p.x = clampf(p.x, 4.0, maxf(4.0, W - tw - 20.0))
	p.y = maxf(p.y, 52.0)
	draw_rect(Rect2(p, Vector2(tw + 16, 24)), Color(0.12, 0.14, 0.11, 0.68))
	draw_string(font, p + Vector2(8, 17), text,
		HORIZONTAL_ALIGNMENT_LEFT, -1, 16, Color(1, 0.98, 0.92))

func _draw_items(list: Array) -> void:
	var items: Array[Dictionary] = scenery.duplicate()
	for c in list:
		items.append({"colonist": c, "pos": c["pos"]})
	items.sort_custom(func(a, b): return a["pos"].y < b["pos"].y)
	for it in items:
		if it.has("colonist"):
			_draw_colonist(it["colonist"])
		else:
			_draw_sprite(it)

func _draw_sprite(it: Dictionary) -> void:
	var tex: Texture2D = it["tex"]
	var size := tex.get_size() * float(it["scale"])
	var sway := sin(t * 1.25 + float(it["phase"])) * float(it["sway"])
	# dentro do transform da vista: compor manualmente
	var v := _view()
	var base: Vector2 = v[1] + it["pos"] * v[0]
	draw_set_transform(base, sway, Vector2(v[0], v[0]))
	draw_texture_rect(tex, Rect2(-size.x / 2.0, -size.y, size.x, size.y), false)
	draw_set_transform(v[1], 0.0, Vector2(v[0], v[0]))

func _draw_colonist(c: Dictionary) -> void:
	_draw_figure(c, c["wait"] <= 0.0, DEMO_PERSON_SCALE)

func _draw_person(c: Dictionary) -> void:
	var scale := CHILD_SCALE if int(c.get("age", 30)) < 13 else PERSON_SCALE
	_draw_figure(c, bool(c.get("moving", false)), scale)
	if str(c.get("status", "")) == "sleeping":
		draw_string(font, c["pos"] + Vector2(12, -52), "💤",
			HORIZONTAL_ALIGNMENT_LEFT, -1, 18, Color(1, 1, 1, 0.9))

func _draw_figure(c: Dictionary, walking: bool, scale: float) -> void:
	var frame := int(c["phase"]) % 4 if walking else 0
	var breathe := 0.0 if walking else sin(t * 2.1 + c["phase"]) * 1.2
	var v := _view()
	var base: Vector2 = v[1] + (c["pos"] + Vector2(0, breathe)) * v[0]
	draw_set_transform(base, 0.0, Vector2(c["facing"] * scale * v[0], scale * v[0]))
	draw_texture_rect_region(c["tex"], Rect2(-32, -84, 64, 84), Rect2(frame * 64, 0, 64, 84))
	draw_set_transform(v[1], 0.0, Vector2(v[0], v[0]))
	var tag := str(c["name"]) + (" · Presidente da Junta" if bool(c.get("president", false)) else "")
	_label(tag, c["pos"] + Vector2(0, -(84.0 * scale + 16.0) + breathe))

func _draw_sea() -> void:
	for k in 3:
		var line := PackedVector2Array()
		for y in range(0, int(H) + 40, 36):
			var x := 150.0 + 26.0 * sin(y / 90.0) + k * 13.0 \
				+ 7.0 * sin(t * 1.1 + y / 64.0 + k * 1.7)
			line.append(Vector2(x, y))
		draw_polyline(line, Color(0.96, 0.99, 0.98, 0.5 - k * 0.14), 4.0 - k, true)
	for i in 26:
		var y := fmod(i * 173.0 + t * 9.0, H)
		var x := 18.0 + fmod(i * 61.0, 118.0)
		var tw := 0.5 + 0.5 * sin(t * 2.4 + i * 2.1)
		draw_line(Vector2(x, y), Vector2(x + 7.0 + tw * 8.0, y),
			Color(0.85, 0.95, 0.97, 0.08 + tw * 0.18), 2.4, true)

func _animal_pos(a: Dictionary) -> Vector2:
	var ang := t * float(a["speed"]) * TAU * 0.16 + float(a["phase"])
	return a["center"] + Vector2(cos(ang) * float(a["rx"]), sin(ang) * float(a["ry"]))

func _draw_animal(a: Dictionary) -> void:
	var p := _animal_pos(a)
	var ang := t * float(a["speed"]) * TAU * 0.16 + float(a["phase"])
	var dir := -sin(ang) * signf(float(a["speed"]))
	var f := 1.0 if dir >= 0.0 else -1.0
	var bob := absf(sin(t * 7.0 + float(a["phase"]))) * 2.2
	var kind := str(a["kind"])
	if kind == "galinha":
		draw_circle(p + Vector2(0, -7 - bob * 0.4), 8.0, Color(0.97, 0.95, 0.90))
		draw_circle(p + Vector2(f * 8, -14 - bob * 0.4), 4.6, Color(0.97, 0.95, 0.90))
		draw_circle(p + Vector2(f * 8, -19 - bob * 0.4), 2.6, Color(0.85, 0.25, 0.2))
		var peck := maxf(0.0, sin(t * 2.6 + float(a["phase"]))) * 5.0
		draw_line(p + Vector2(f * 11, -14), p + Vector2(f * 16, -10 + peck), Color(0.95, 0.65, 0.2), 2.2, true)
		return
	var body_col := Color(0.62, 0.42, 0.26) if kind == "cao" else Color(0.32, 0.32, 0.36)
	var bl := 17.0 if kind == "cao" else 13.0
	for lx in [-bl * 0.6, bl * 0.55]:
		var swing := sin(t * 9.0 + float(a["phase"]) + lx) * 4.0
		draw_line(p + Vector2(lx, -8), p + Vector2(lx + swing, 0), body_col.darkened(0.25), 3.4, true)
	draw_circle(p + Vector2(-bl * 0.5, -13 - bob), 8.5, body_col)
	draw_circle(p + Vector2(bl * 0.45, -14 - bob), 8.5, body_col)
	draw_circle(p + Vector2(f * (bl + 3), -20 - bob), 6.5, body_col)
	draw_circle(p + Vector2(f * (bl + 1), -27 - bob), 3.2, body_col.darkened(0.2))
	var wag := sin(t * 10.0 + float(a["phase"])) * (5.0 if kind == "cao" else 2.5)
	draw_line(p + Vector2(-f * bl, -16 - bob), p + Vector2(-f * (bl + 10), -26 - bob + wag), body_col.darkened(0.15), 3.6, true)

func _draw_leaves() -> void:
	if real and (phase == "noite" or phase == "madrugada"):
		return
	for lf in leaves:
		var p: Vector2 = lf["pos"]
		var sway := sin(t * 3.0 + float(lf["phase"])) * 4.0
		draw_circle(p + Vector2(sway, 0), 2.6, Color(0.55, 0.72, 0.38, 0.65))

func _draw_smoke() -> void:
	var bases: Array = [Vector2(468, 140), Vector2(792, 132)]
	if real:
		bases = []
		for l in locations:
			if l is Dictionary and str(l.get("type", "")) == "casa":
				var r := Rect2(_grid(float(l["x"]), float(l["y"])), _grid(float(l["w"]), float(l["h"])))
				bases.append(Vector2(r.get_center().x + r.size.x * 0.28, r.position.y - 6))
	for base in bases:
		for i in 9:
			var life := fmod(t * 0.14 + i / 9.0, 1.0)
			var p: Vector2 = base + Vector2(life * 44.0 + sin(life * 9.0 + i) * 5.0, -life * 74.0)
			var r := 5.0 + life * 17.0
			draw_circle(p, r, Color(0.96, 0.96, 0.94, 0.30 * (1.0 - life)))

func _draw_birds() -> void:
	if real and (phase == "noite" or phase == "madrugada"):
		return
	for b in birds:
		var p: Vector2 = b["pos"]
		var flap := sin(t * 9.0 + b["phase"]) * 5.0
		var col := Color(0.16, 0.2, 0.26, 0.85)
		draw_line(p + Vector2(-11, flap), p + Vector2(-2, -1), col, 2.6, true)
		draw_line(p + Vector2(11, flap), p + Vector2(2, -1), col, 2.6, true)
		draw_circle(p, 3.0, col)

func _draw_cloud_shadows() -> void:
	for i in 3:
		var x := fmod(i * 470.0 + t * 13.0, W + 420.0) - 210.0
		var y := 120.0 + i * 190.0
		draw_circle(Vector2(x, y), 130.0, Color(0.14, 0.24, 0.16, 0.07))
		draw_circle(Vector2(x + 90, y + 24), 90.0, Color(0.14, 0.24, 0.16, 0.06))
