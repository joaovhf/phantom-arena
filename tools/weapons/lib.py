import bpy,bmesh,math,os,sys
from mathutils import Vector,Matrix
S=os.environ.get('PA_TMP','/tmp/pa-weapons/')  # scratch; needs a bld/ subfolder; masks and GLBs land there, then gltf-transform meshopt -> assets/weapons
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/weapons/')
# class: grey base, metalness, tintable, roughness
C={'alu':(.030,.55,1,.52),'steel':(.035,.9,0,.36),'poly':(.022,0,1,.68),'rub':(.012,0,0,.9),'dark':(.006,.2,0,.8),'bare':(.35,1,0,.3)}
MESH={}
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); MESH.clear()
def _fin(n,me,mat,bev,seg=2,ang=35,node='body'):
    o=bpy.data.objects.new(n,me); bpy.context.scene.collection.objects.link(o)
    o['mat']=mat;o['node']=node
    if bev:
        m=o.modifiers.new('b','BEVEL');m.width=bev;m.segments=seg;m.limit_method='ANGLE';m.angle_limit=math.radians(ang);m.harden_normals=False
    return o
def prof(pts,w,mat='alu',bev=.0012,x=0,node='body',n='p',seg=2,ang=35,taper=None):
    bm=bmesh.new();a=[bm.verts.new((x-w/2,p[0],p[1])) for p in pts];b=[bm.verts.new((x+w/2,p[0],p[1])) for p in pts]
    bm.faces.new(a);bm.faces.new(b[::-1])
    for i in range(len(pts)): j=(i+1)%len(pts);bm.faces.new((a[j],a[i],b[i],b[j]))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    me=bpy.data.meshes.new(n);bm.to_mesh(me);bm.free();return _fin(n,me,mat,bev,seg,ang,node)
def box(x0,x1,y0,y1,z0,z1,mat='alu',bev=.0012,node='body',seg=2):
    return prof([(y0,z0),(y1,z0),(y1,z1),(y0,z1)],x1-x0,mat,bev,(x0+x1)/2,node,seg=seg)
def xsec(pts,y0,y1,mat='alu',bev=.0012,node='body',seg=2,ang=35): # cross-section (x,z) extruded along y
    bm=bmesh.new();a=[bm.verts.new((p[0],y0,p[1])) for p in pts];b=[bm.verts.new((p[0],y1,p[1])) for p in pts]
    bm.faces.new(a);bm.faces.new(b[::-1])
    for i in range(len(pts)): j=(i+1)%len(pts);bm.faces.new((a[j],a[i],b[i],b[j]))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    me=bpy.data.meshes.new('x');bm.to_mesh(me);bm.free();return _fin('x',me,mat,bev,seg,ang,node)
def lathe(pr,z,x=0,mat='steel',seg=24,node='body',axis='y',c=None):
    bm=bmesh.new();R=[]
    for (y,r) in pr:
        ring=[]
        for k in range(seg):
            t=2*math.pi*k/seg;u,v=math.cos(t)*r,math.sin(t)*r
            if axis=='y': p=(x+u,y,z+v)
            elif axis=='x': p=(y,c[0]+u,c[1]+v)
            else: p=(x+u,c+v,y)
            ring.append(bm.verts.new(p))
        R.append(ring)
    for a,b in zip(R,R[1:]):
        for k in range(seg): j=(k+1)%seg;bm.faces.new((a[k],a[j],b[j],b[k]))
    if pr[0]!=pr[-1]:
        bm.faces.new(R[0][::-1]);bm.faces.new(R[-1])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    me=bpy.data.meshes.new('l');bm.to_mesh(me);bm.free();return _fin('l',me,mat,.0004,1,40,node)
def tube(y0,y1,r,ri,z,mat='steel',seg=24,node='body',x=0,e=.0006):
    return lathe([(y0,ri),(y0,r-e),(y0+e,r),(y1-e,r),(y1,r-e),(y1,ri),(y0+.0005 if ri<.002 else y0,ri)][:-1]+[(y0,ri)],z,x,mat,seg,node)
def pin(y,z,r=.003,w=.03,mat='steel',node='body',slot=True,x=0):
    o=lathe([(x-w/2,r*.8),(x-w/2+.0005,r),(x+w/2-.0005,r),(x+w/2,r*.8)],0,mat=mat,seg=14,node=node,axis='x',c=(y,z))
    if slot: cut(o,box(x-w/2-.002,x-w/2+.0008,y-r*.18,y+r*.18,z-r,z+r,bev=0));cut(o,box(x+w/2-.0008,x+w/2+.002,y-r,y+r,z-r*.18,z+r*.18,bev=0))
    return o
def loft(secs,mat='poly',node='body',n=28,p=2.6,sub=0): # secs: (y,z,ry,rx[,tilt])
    bm=bmesh.new();R=[]
    for s in secs:
        y,z,ry,rx=s[:4];t=s[4] if len(s)>4 else 0;ring=[]
        for k in range(n):
            a=2*math.pi*k/n;c,q=math.cos(a),math.sin(a)
            u=ry*math.copysign(abs(c)**(2/p),c);v=rx*math.copysign(abs(q)**(2/p),q)
            ring.append(bm.verts.new((v,y+u*math.cos(t),z+u*math.sin(t))))
        R.append(ring)
    for a,b in zip(R,R[1:]):
        for k in range(n): j=(k+1)%n;bm.faces.new((a[k],a[j],b[j],b[k]))
    bm.faces.new(R[0]);bm.faces.new(R[-1][::-1]);bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    me=bpy.data.meshes.new('g');bm.to_mesh(me);bm.free();return _fin('g',me,mat,.0012,2,50,node)
def cut(o,c,op='DIFFERENCE'):
    # apply existing modifiers of cutter lazily; the boolean goes BEFORE the bevel
    m=o.modifiers.new('c','BOOLEAN');m.operation=op;m.object=c;m.solver='EXACT'
    if len(o.modifiers)>1 and o.modifiers[0].type=='BEVEL':
        i=len(o.modifiers)-1
        o.modifiers.move(i,max(0,next(k for k,x in enumerate(o.modifiers) if x.type=='BEVEL')))
    c['cutter']=1;return o
def slot(y,z,l,h,x0,x1,mat='alu'): # rounded slot cutter through X
    r=h/2*.98;pts=[]
    for k in range(5): a=-math.pi/2+math.pi*k/4;pts.append((y+l/2-r+r*math.cos(a),z+r*math.sin(a)))
    for k in range(5): a=math.pi/2+math.pi*k/4;pts.append((y-l/2+r+r*math.cos(a),z+r*math.sin(a)))
    return prof(pts,x1-x0,bev=0,x=(x0+x1)/2)
def rotz(o,deg,cx,cz): # rotate about Y axis through (cx,cz)
    o.data.transform(Matrix.Translation((cx,0,cz))@Matrix.Rotation(math.radians(deg),4,'Y')@Matrix.Translation((-cx,0,-cz)));return o
def rail(y0,y1,z,node='body',cx=0,rot=0,cz=0): # z = base; adds 9.4 mm height
    b=xsec([(-.0078,z),(.0078,z),(.0078,z+.004),(-.0078,z+.004)],y0,y1,bev=.0004,node=node,seg=1)
    L=[b];n=int((y1-y0)/.01)
    for i in range(n):
        y=y0+(i+.5)*(y1-y0)/n
        L.append(xsec([(-.0078,z+.0035),(.0078,z+.0035),(.0106,z+.0062),(.0106,z+.0068),(.0082,z+.0092),(-.0082,z+.0092),(-.0106,z+.0068),(-.0106,z+.0062)],y-.0027,y+.0027,bev=.0005,node=node,seg=1))
    if rot: [rotz(o,rot,0,cz) for o in L]
    return L
def handguard(y0,y1,z,r=.0215,ri=.017,mlok=True,mat='alu',top=True,seg=8,rb=None):
    e=r*.414;q=[(e,r),(r,e),(r,-e),(e,-r),(-e,-r),(-r,-e),(-r,e),(-e,r)]
    o=xsec([(a,z+b) for a,b in q],y0,y1,mat,.0018)
    k=ri/r;cut(o,xsec([(a*k,z+b*k) for a,b in q],y0-.01,y1+.01,bev=0))
    if mlok:
        n=int((y1-y0-.02)/.04)
        for i in range(n):
            y=y0+(y1-y0)/2+(i-(n-1)/2)*.04
            cut(o,slot(y,z,.031,.0072,-.05,.05))
            c=slot(y,0,.031,.0072,-.05,0);c.data.transform(Matrix.Translation((0,0,z))@Matrix.Rotation(math.radians(-90),4,'Y'));cut(o,c)
            for s in(45,-45):
                c=slot(y+.02,0,.018,.006,-.05,.05);c.data.transform(Matrix.Translation((0,0,z))@Matrix.Rotation(math.radians(s),4,'Y'));cut(o,c)
    if top: rail(y0,y1,z+r-.0005 if rb is None else rb)
    for yy in(y0+.007,y0+.018): pin(yy,z-r*.55,.0022,r*1.93,'steel')
    return o
def grip(y=0,z=0,h=.1,node='body',top=.045,sc=1): # AR style pistol grip; palm at y,z. rakes back
    k=math.tan(math.radians(24));T=-math.radians(8)
    sec=[]
    for t,ry,rx in[(-.058,.0235,.0150),(-.055,.025,.0162),(-.040,.0235,.0158),(-.018,.0222,.0152),(.0,.0232,.0150),(.016,.0218,.0142),(.028,.0225,.0136),(.040,.026,.013),(top,.028,.0128)]:
        sec.append((y+t*k,z+t,ry*sc,rx*sc,T))
    g=loft(sec,'poly',node,32,2.5)
    # finger-side grooves / texture panels are carried by the stipple normal map; add backstrap ribs
    return g
def guard(y0,y1,z0,z1,w=.011,th=.0028,mat='alu',node='body'):
    p=[(y0,z1),(y0-.002,z0+.008),(y0+.006,z0),(y1-.008,z0),(y1,z0+.010),(y1+.002,z1)]
    o=[( y0+th,z1),(y0+th-.001,z0+.010),(y0+.008,z0+th),(y1-.010,z0+th),(y1-th,z0+.012),(y1-th+.002,z1)]
    return prof(p+o[::-1],w,mat,.0009)
def trigger(y,z,node='trigger',L=.024,w=.0065):
    pts=[(y-.004,z),(y+.004,z),(y+.0035,z-L*.35),(y+.0045,z-L*.7),(y+.008,z-L),(y+.0055,z-L-.001),(y+.0005,z-L*.72),(y-.001,z-L*.35)]
    return prof(pts,w,'steel',.0011,node=node)
def magazine(y,z,h,ly=.064,w=.0225,curve=.0,lean=.0,ribs=True,mat='poly',node='mag',floor=True):
    n=9;f=[];b=[]
    for i in range(n+1):
        t=i/n;zz=z-h*t;yy=y+lean*t+curve*t*t;f.append((yy+ly/2,zz));b.append((yy-ly/2,zz))
    o=prof(f+b[::-1],w,mat,.0022,node=node,ang=50,seg=3)
    if ribs:
        for s in(-1,1):
            for dy in(-.22,0,.22):
                F=[];B=[]
                for i in range(2,n): 
                    t=i/n;zz=z-h*t;yy=y+lean*t+curve*t*t+dy*ly;F.append((yy+.0045,zz));B.append((yy-.0045,zz))
                prof(F+B[::-1],.003,mat,.0008,x=s*(w/2-.0003),node=node)
    if floor:
        t=1;yy=y+lean+curve;sl=(lean+2*curve)/h
        prof([(yy-ly/2-.003,z-h+.004),(yy+ly/2+.003,z-h+.004),(yy+ly/2+.0035,z-h-.012),(yy-ly/2-.003,z-h-.012)],w+.004,mat,.0022,node=node,seg=3)
    # feed lips and top round
    box(-w*.32,w*.32,y-ly*.45,y+ly*.42,z-.001,z+.006,'steel',.001,node)
    r=lathe([(y-ly*.42,.0046),(y+ly*.1,.0046),(y+ly*.18,.0034),(y+ly*.40,.0008)],z+.006,mat='brass',seg=14,node=node)
    return o
def stock(y0,z,L=.17,node='body',drop=.095): # collapsible carbine stock, buffer tube axis z, y0=front of tube
    tube(y0-L*.99,y0,.0148,.012,z,'alu',24)
    lathe([(y0-.012,.0148),(y0-.012,.0185),(y0-.004,.0185),(y0-.004,.0148)],z,mat='steel',seg=20) # castle nut
    a=y0-L-.012
    b=prof([(y0-.055,z+.019),(y0-.048,z+.012),(y0-.050,z-.016),(y0-.075,z-.022),(y0-.095,z-.030),(a+.035,z-drop+.018),(a+.020,z-drop),(a+.004,z-drop-.003),(a,z-drop+.004),(a-.004,z+.012),(a+.002,z+.020),(a+.012,z+.0225)],.036,'poly',.005,seg=3)
    cut(b,prof([(y0-.106,z-.041),(a+.034,z-drop+.034),(a+.024,z-drop+.034),(a+.024,z-.041)],.08,bev=0))
    cut(b,slot(a+.032,z-.026,.030,.006,-.05,.05))
    for s in(-1,1): box(s*.0205-.004,s*.0205+.004,a+.012,y0-.058,z-.010,z+.012,'poly',.003)
    prof([(a+.001,z+.021),(a-.004,z+.013),(a+.0005,z-drop+.004),(a+.004,z-drop-.003),(a-.006,z-drop-.003),(a-.013,z-drop+.006),(a-.015,z+.010),(a-.008,z+.021)],.0365,'rub',.0025)
    for i in range(9): box(-.0186,.0186,a-.0165,a-.006,z+.008-i*.0105,z+.0125-i*.0105,'rub',.001)
    prof([(y0-.075,z-.020),(y0-.058,z-.019),(y0-.058,z-.027),(y0-.075,z-.029)],.016,'poly',.0015)
def flashhider(y,z,r=.011,L=.045):
    o=lathe([(y,.0055),(y,r*.95),(y+.002,r),(y+.010,r),(y+.011,r*.9),(y+.013,r*.9),(y+.014,r),(y+L-.001,r),(y+L,r*.93),(y+L,.0045),(y+.012,.0045)],z,mat='steel',seg=24)
    for a in(0,60,120):
        c=slot(y+.029,0,.022,.0032,-.03,.03);c.data.transform(Matrix.Translation((0,0,z))@Matrix.Rotation(math.radians(a),4,'Y'));cut(o,c)
def brake(y,z,r=.0125,L=.06):
    o=lathe([(y,.0055),(y,r*.9),(y+.003,r),(y+L-.001,r),(y+L,r*.93),(y+L,.005),(y+.01,.005)],z,mat='steel',seg=24)
    for i in range(3): cut(o,slot(y+.017+i*.0145,z,.0085,.013,-.03,.03))
def fsight(y,z,node='irons'): # flip-up front, base sits on rail top z
    box(-.0115,.0115,y-.011,y+.011,z-.004,z+.004,'alu',.0015,node)
    for s in(-1,1): prof([(y-.006,z+.003),(y+.006,z+.003),(y+.004,z+.019),(y+.001,z+.0245),(y-.003,z+.0245),(y-.004,z+.019)],.0028,'alu',.0008,x=s*.0085,node=node)
    lathe([(z+.004,.0024),(z+.012,.0024),(z+.0125,.0011),(z+.0195,.00095)],0,mat='steel',seg=10,node=node,axis='z',c=y)
    box(-.0085,.0085,y-.004,y+.004,z+.003,z+.009,'alu',.0008,node)
def rsight(y,z,node='irons'):
    box(-.0115,.0115,y-.012,y+.012,z-.004,z+.004,'alu',.0015,node)
    cz=z+.0195;pts=[(-.0052,z+.003),(.0052,z+.003),(.0052,cz-.0072)]+[(.0078*math.cos(math.radians(t)),cz+.0078*math.sin(math.radians(t))) for t in range(-40,221,20)]+[(-.0052,cz-.0072)]
    o=xsec(pts,y-.0022,y+.0022,'alu',.0009,node);cut(o,lathe([(y-.02,.0046),(y+.02,.0046)],cz,seg=24))
    for s in(-1,1): prof([(y-.006,z+.003),(y+.006,z+.003),(y+.003,z+.013),(y-.003,z+.013)],.0025,'alu',.0008,x=s*.0092,node=node)
    pin(y+.004,z+.004,.0032,.027,'steel',node)
def upper(y0,y1,z,w=.030,h=.034): # AR-like flat-top upper round bore at z
    q=[(-.6,1),(.6,1),(1,.55),(1,-.7),(.8,-1),(-.8,-1),(-1,-.7),(-1,.55)]
    return xsec([(a*w/2,z+b*h/2) for a,b in q],y0,y1,'alu',.0022,seg=3)
# ---------- finalise
def build(out,meta,lod=.16,size=1024,spp=12):
    sc=bpy.context.scene;dg=bpy.context.evaluated_depsgraph_get()
    obs=[o for o in sc.objects if o.type=='MESH' and not o.get('cutter')]
    new=[]
    for o in obs:
        me=bpy.data.meshes.new_from_object(o.evaluated_get(dg),depsgraph=dg)
        me.transform(o.matrix_world)
        me.shade_smooth();me.set_sharp_from_angle(angle=math.radians(42))
        t=bpy.data.objects.new('t',me);sc.collection.objects.link(t);wm=t.modifiers.new('w','WEIGHTED_NORMAL');wm.keep_sharp=True;wm.weight=60;wm.mode='FACE_AREA'
        g2=bpy.context.evaluated_depsgraph_get();me=bpy.data.meshes.new_from_object(t.evaluated_get(g2),depsgraph=g2)
        n=bpy.data.objects.new('e',me);n['mat']=o['mat'];n['node']=o['node'];new.append(n)
    for o in list(sc.objects): bpy.data.objects.remove(o)
    groups={}
    for o in new:
        sc.collection.objects.link(o);me=o.data
        for l in list(me.uv_layers): me.uv_layers.remove(l)
        me.uv_layers.new(name='UVMap');u=me.uv_layers.new(name='UVd')
        ca=me.color_attributes.new('Col','FLOAT_COLOR','CORNER');m=o['mat'];col=C.get(m,(.03,1,0,.4))
        for p in me.polygons:
            nn=p.normal;ax=max(range(3),key=lambda i:abs(nn[i]))
            for li in p.loop_indices:
                v=me.vertices[me.loops[li].vertex_index].co
                u.data[li].uv=((v.y,v.z) if ax==0 else (v.x,v.z) if ax==1 else (v.y,v.x))
                u.data[li].uv=u.data[li].uv*20.0
                ca.data[li].color=col
        me.materials.clear();mk='pa_std' if m in C else 'pa_'+m
        me.materials.append(bpy.data.materials.get(mk) or bpy.data.materials.new(mk))
        groups.setdefault(o['node'],[]).append(o)
    J=[]
    for k,L in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in L:o.select_set(True)
        bpy.context.view_layer.objects.active=L[0];bpy.ops.object.join();L[0].name=k;L[0].data.name=k;L[0].data.uv_layers.active_index=0;J.append(L[0])
        for ch in('mat','node'): 
            if ch in L[0]: del L[0][ch]
    bpy.ops.object.select_all(action='DESELECT')
    for o in J:o.select_set(True)
    bpy.context.view_layer.objects.active=J[0]
    bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.002,area_weight=0,correct_aspect=True,scale_to_bounds=False)
    try: bpy.ops.uv.select_all(action='SELECT');bpy.ops.uv.pack_islands(margin=.0025,rotate=True,shape_method='AABB')
    except Exception as e: print('pack',e)
    bpy.ops.object.mode_set(mode='OBJECT')
    img=bpy.data.images.new('mask',size,size,float_buffer=False);img.colorspace_settings.name='Non-Color'
    sc.render.engine='CYCLES';sc.cycles.samples=spp;sc.cycles.device='CPU';sc.render.bake.margin=6
    for m in bpy.data.materials:
        m.use_nodes=True;nt=m.node_tree;nt.nodes.clear();N=nt.nodes.new;Lk=nt.links.new
        ao=N('ShaderNodeAmbientOcclusion');ao.inputs['Distance'].default_value=.03;ao.samples=8
        bv=N('ShaderNodeBevel');bv.samples=6;bv.inputs['Radius'].default_value=.0016
        ge=N('ShaderNodeNewGeometry');d=N('ShaderNodeVectorMath');d.operation='DOT_PRODUCT';Lk(bv.outputs[0],d.inputs[0]);Lk(ge.outputs['True Normal'],d.inputs[1])
        mr=N('ShaderNodeMapRange');mr.inputs[1].default_value=.997;mr.inputs[2].default_value=.90;Lk(d.outputs['Value'],mr.inputs[0])
        nz=N('ShaderNodeTexNoise');nz.inputs['Scale'].default_value=55;nz.inputs['Detail'].default_value=6;nz.inputs['Roughness'].default_value=.7
        tc=N('ShaderNodeTexCoord');Lk(tc.outputs['Object'],nz.inputs['Vector'])
        cb=N('ShaderNodeCombineColor');em=N('ShaderNodeEmission');ou=N('ShaderNodeOutputMaterial')
        Lk(ao.outputs['AO'],cb.inputs[0]);Lk(mr.outputs[0],cb.inputs[1]);Lk(nz.outputs[0],cb.inputs[2]);Lk(cb.outputs[0],em.inputs[0]);Lk(em.outputs[0],ou.inputs[0])
        t=N('ShaderNodeTexImage');t.image=img;nt.nodes.active=t
    bpy.ops.object.bake(type='EMIT',margin=6)
    img.filepath_raw=S+'bld/'+out+'_mask.png';img.file_format='PNG';img.save()
    os.system(f"ffmpeg -v error -y -i {S}bld/{out}_mask.png -q:v 4 {S}bld/{out}_mask.jpg")
    for m in bpy.data.materials: m.node_tree.nodes.clear();b=m.node_tree.nodes.new('ShaderNodeBsdfPrincipled');o2=m.node_tree.nodes.new('ShaderNodeOutputMaterial');m.node_tree.links.new(b.outputs[0],o2.inputs[0])
    # lod1
    bpy.ops.object.select_all(action='DESELECT');D=[]
    for o in J:
        if o.name in('irons',) and meta.get('noironslod'): continue
        c=o.copy();c.data=o.data.copy();sc.collection.objects.link(c);D.append(c)
    for c in D:c.select_set(True)
    bpy.context.view_layer.objects.active=D[0];bpy.ops.object.join();l=D[0];l.name='lod1'
    m=l.modifiers.new('d','DECIMATE');m.ratio=lod
    for k,v in meta.items(): J[0][k]=v
    for o in J:print('NODE',o.name,len(o.data.polygons),sum(len(p.vertices)-2 for p in o.data.polygons))
    bpy.ops.export_scene.gltf(filepath=S+'bld/'+out+'.glb',export_apply=True,export_animations=False,export_yup=True,export_vertex_color='ACTIVE',export_all_vertex_colors=True,export_extras=False,export_texcoords=True,export_normals=True)
