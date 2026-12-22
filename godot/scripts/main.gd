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
var generation_label := "1.ª geração · ano 1"
var colonists: Array[Dictionary] = []
var scenery: Array[Dictionary] = []
var birds: Array[Dictionary] = []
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
var poll_acc := 0.0
var people: Dictionary = {}  # id -> {name,pos,target,tex,phase,facing,status,age}

func _ready() -> void:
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
	for i in 6:
		birds.append({"pos": Vector2(rng.randf_range(0, W), rng.randf_range(36, 140)),
			"speed": rng.randf_range(34.0, 58.0), "phase": rng.randf() * TAU})
	_poll_js_state()
	_announce_ready()
	if "--capture" in OS.get_cmdline_user_args():
		for i in 110:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png("/tmp/godot-arte.png")
		get_tree().quit()

func _announce_ready() -> void:
	if OS.has_feature("web"):
		JavaScriptBridge.eval(
			"window.parent.postMessage({type:'aldeia-godot-ready'}, window.location.origin)")

func _add(tex: Texture2D, pos: Vector2, scale := 1.0, sway := 0.0) -> void:
	scenery.append({"tex": tex, "pos": pos, "scale": scale, "sway": sway,
		"phase": rng.randf() * TAU})

func _build_scenery() -> void:
	_add(TEX_ARVORES["pinheiro"], Vector2(268, 210), 1.05, 0.012)
	_add(TEX_ARVORES["pinheiro"], Vector2(300, 520), 0.92, 0.012)
	_add(TEX_ARVORES["pinheiro"], Vector2(1064, 190), 1.1, 0.012)
	_add(TEX_ARVORES["frondosa"], Vector2(628, 196), 0.95, 0.016)
	_add(TEX_ARVORES["frondosa"], Vector2(1018, 452), 1.08, 0.016)
	_add(TEX_ARVORES["frondosa"], Vector2(356, 606), 0.9, 0.016)
	_add(TEX_ARVORES["oliveira"], Vector2(952, 596), 0.98, 0.014)
	_add(TEX_ARVORES["oliveira"], Vector2(512, 128), 0.8, 0.014)
	_add(TEX_ARVORES["oliveira"], Vector2(1086, 330), 0.86, 0.014)
	_add(TEX_PROPS, Vector2(552, 322), 0.9)
	_add(TEX_PROPS, Vector2(724, 316), 0.8)
	_add(TEX_VEDACAO, Vector2(392, 452), 1.0)
	_add(TEX_VEDACAO, Vector2(872, 444), 1.0)
	_add(TEX_ROCHAS, Vector2(238, 392), 0.9)
	_add(TEX_ROCHAS, Vector2(1096, 560), 1.05)
	for p in [Vector2(500, 452), Vector2(792, 462), Vector2(330, 330),
			Vector2(936, 300), Vector2(596, 560), Vector2(700, 150)]:
		_add(TEX_ARBUSTO, p, rng.randf_range(0.8, 1.1), 0.02)
	for i in 34:
		var p := Vector2(rng.randf_range(240, W - 24), rng.randf_range(70, H - 16))
		if p.distance_to(PRACA) > 185.0:
			_add(TEX_TUFO, p, rng.randf_range(0.7, 1.15), 0.05)
	# casas da demo: marcadas para não aparecerem com estado real
	_add(TEX_CASA[0], HOUSES[0], 0.98)
	scenery[-1]["demo_only"] = true
	_add(TEX_CASA[1], HOUSES[1], 0.98)
	scenery[-1]["demo_only"] = true

func _poll_js_state() -> void:
	if not OS.has_feature("web"):
		return
	var raw = JavaScriptBridge.eval(
		"(window.parent && window.parent.aldeiaStateJson) || window.aldeiaStateJson || ''")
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
			}
	for id in people.keys():
		if not seen.has(id):
			people.erase(id)

func _process(delta: float) -> void:
	t += delta
	poll_acc += delta
	if poll_acc >= 0.5:
		poll_acc = 0.0
		_poll_js_state()
	if real:
		for id in people:
			var c: Dictionary = people[id]
			var to_target: Vector2 = c["target"] - c["pos"]
			if to_target.length() > 3.0:
				var step: float = minf(to_target.length(), 55.0 * delta)
				c["pos"] += to_target.normalized() * step
				c["phase"] += delta * 6.4
				if absf(to_target.x) > 4.0:
					c["facing"] = signf(to_target.x)
				c["moving"] = true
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
	queue_redraw()

func _view() -> Array:
	var size := get_viewport_rect().size
	var s := minf(size.x / W, size.y / H)
	return [s, (size - Vector2(W, H) * s) / 2.0]

func _unhandled_input(event: InputEvent) -> void:
	if not real or not OS.has_feature("web"):
		return
	var pressed := false
	var at := Vector2.ZERO
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		pressed = true
		at = event.position
	elif event is InputEventScreenTouch and event.pressed:
		pressed = true
		at = event.position
	if not pressed:
		return
	var v := _view()
	var p: Vector2 = (at - v[1]) / v[0]
	# residentes primeiro (alvo pequeno), depois edifícios
	for id in people:
		if p.distance_to(people[id]["pos"] + Vector2(0, -40)) < 42.0:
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
	_draw_birds()
	_draw_cloud_shadows()
	if real and (phase == "noite" or phase == "madrugada"):
		draw_rect(Rect2(0, 0, W, H), Color(0.05, 0.08, 0.22, 0.42))
	elif real and phase == "por_do_sol":
		draw_rect(Rect2(0, 0, W, H), Color(0.98, 0.55, 0.25, 0.14))
	else:
		draw_rect(Rect2(0, 0, W, H), Color(1.0, 0.86, 0.62, 0.055))
	if real and (weather == "chuva" or weather == "temporal"):
		for i in 90:
			var x := fmod(i * 137.0 + t * 260.0, W)
			var y := fmod(i * 89.0 + t * 420.0, H)
			draw_line(Vector2(x, y), Vector2(x - 4, y + 14), Color(0.8, 0.9, 1, 0.35), 1.6)
	for i in 26:
		var a := 0.16 * (1.0 - i / 26.0)
		draw_rect(Rect2(0, H - i * 3, W, 3), Color(0.16, 0.2, 0.12, a * 0.5))
		draw_rect(Rect2(0, i * 2, W, 2), Color(0.16, 0.2, 0.12, a * 0.35))
	draw_rect(Rect2(0, 0, W, 48), Color(0.10, 0.14, 0.12, 0.55))
	var head := "%s  ·  %s" % [village_name, generation_label]
	if real:
		head += "  ·  %02dh" % hour
	draw_string(font, Vector2(20, 32), head,
		HORIZONTAL_ALIGNMENT_LEFT, -1, 21, Color(1, 0.98, 0.92))
	draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)

func _draw_real() -> void:
	# terreno limpo por bioma
	var ground := Color(0.56, 0.72, 0.47)
	if biome == "floresta":
		ground = Color(0.42, 0.62, 0.40)
	elif biome == "montanha":
		ground = Color(0.62, 0.68, 0.52)
	elif biome == "planicie":
		ground = Color(0.72, 0.76, 0.48)
	draw_rect(Rect2(0, 0, W, H), ground)
	for i in 26:
		var p := Vector2(fmod(i * 211.0, W), fmod(i * 149.0, H))
		draw_circle(p, 60.0 + fmod(i * 37.0, 70.0), Color(1, 1, 1, 0.045))
	if biome == "costa":
		draw_rect(Rect2(0, 0, W * 0.13, H), Color(0.18, 0.52, 0.66))
		draw_rect(Rect2(W * 0.13, 0, W * 0.07, H), Color(0.92, 0.85, 0.68))
		_draw_sea()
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
	items.sort_custom(func(a, b): return a["pos"].y < b["pos"].y)
	for it in items:
		if it.has("person"):
			_draw_person(it["person"])
		elif it.has("loc"):
			_draw_location(it["loc"])
		else:
			_draw_sprite(it)

func _draw_location(l: Dictionary) -> void:
	var top_left := _grid(float(l["x"]), float(l["y"]))
	var size := _grid(float(l["w"]), float(l["h"]))
	var rect := Rect2(top_left, size)
	var type := str(l.get("type", ""))
	if type == "praia" or type == "pesca":
		return
	if type == "praca":
		draw_rect(rect, Color(0.88, 0.82, 0.70))
		draw_rect(rect, Color(0.55, 0.48, 0.38), false, 3.0)
		for i in int(size.x / 26.0):
			draw_line(top_left + Vector2(i * 26, 0), top_left + Vector2(i * 26, size.y),
				Color(0.6, 0.53, 0.42, 0.5), 1.5)
		draw_circle(rect.get_center(), 16.0, Color(0.45, 0.70, 0.82))
		_label(str(l["name"]), rect.get_center() + Vector2(0, -size.y / 2.0 - 8))
		return
	if type == "casa":
		var tex: Texture2D = TEX_CASA[absi(str(l["id"]).hash()) % 2]
		var s := clampf(size.x / 150.0, 0.55, 1.05)
		var ts := tex.get_size() * s
		var base := Vector2(rect.get_center().x, rect.end.y)
		draw_texture_rect(tex, Rect2(base.x - ts.x / 2, base.y - ts.y, ts.x, ts.y), false)
		return
	# serviço/edifício: fachada, telhado, porta, janelas, letreiro
	var facade := Color(0.96, 0.92, 0.84)
	if l.get("facade") != null and str(l["facade"]).begins_with("#"):
		facade = Color.html(str(l["facade"]))
	var body := Rect2(top_left + Vector2(4, size.y * 0.32),
		Vector2(size.x - 8, size.y * 0.68))
	draw_rect(body.grow(2), Color(0, 0, 0, 0.12))
	draw_rect(body, facade)
	var roof := PackedVector2Array([
		top_left + Vector2(-2, size.y * 0.36),
		top_left + Vector2(size.x / 2, -size.y * 0.08),
		top_left + Vector2(size.x + 2, size.y * 0.36)])
	draw_colored_polygon(roof, Color(0.72, 0.32, 0.20))
	var door := Rect2(rect.get_center().x - 9, rect.end.y - 34, 18, 34)
	draw_rect(door, Color(0.38, 0.24, 0.14))
	var night := phase == "noite" or phase == "madrugada"
	for wx in [top_left.x + 12, rect.end.x - 30]:
		draw_rect(Rect2(wx, body.position.y + 14, 18, 20),
			Color(1, 0.82, 0.45) if night else Color(0.62, 0.78, 0.86))
	var icon: String = ICONS.get(type, "🏠")
	_label("%s %s" % [icon, str(l["name"])], Vector2(rect.get_center().x, top_left.y - 12))
	if l.get("open") != null:
		draw_circle(Vector2(rect.end.x - 6, top_left.y - 16), 6.0,
			Color(0.18, 0.62, 0.27) if bool(l["open"]) else Color(0.79, 0.16, 0.16))

func _label(text: String, center: Vector2) -> void:
	var tw := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, 15).x
	var p := center - Vector2(tw / 2 + 7, 18)
	draw_rect(Rect2(p, Vector2(tw + 14, 22)), Color(0.12, 0.14, 0.11, 0.55))
	draw_string(font, p + Vector2(7, 16), text,
		HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(1, 0.98, 0.92))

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
	_draw_figure(c, c["wait"] <= 0.0, 1.12)

func _draw_person(c: Dictionary) -> void:
	var scale := 0.72 if int(c.get("age", 30)) < 13 else 1.05
	_draw_figure(c, bool(c.get("moving", false)), scale)
	if str(c.get("status", "")) == "sleeping":
		draw_string(font, c["pos"] + Vector2(16, -96), "💤",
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
	_label(tag, c["pos"] + Vector2(0, -100 + breathe))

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

func _draw_smoke() -> void:
	if real:
		return
	for base in [Vector2(468, 140), Vector2(792, 132)]:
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
