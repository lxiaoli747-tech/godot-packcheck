"""Build synthetic projects only. No real game data is needed."""
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile
from pathlib import Path
from struct import pack
import zlib
import sys

def sample_png():
    def chunk(k,data):
        return pack('>I',len(data))+k+data+pack('>I',zlib.crc32(k+data))
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',pack('>IIBBBBB',1,1,8,6,0,0,0))
        +chunk(b'IDAT',zlib.compress(bytes([0,27,148,118,255])))+chunk(b'IEND',b''))

base={
    'project.godot': 'config_version=5\n[application]\nconfig/name="Pond"\nrun/main_scene="res://Main.tscn"\n',
    'Main.tscn': '''[gd_scene load_steps=3 format=3]

[ext_resource type="Texture2D" path="res://art/Leaf.png" id="1"]
[ext_resource type="Script" path="res://water.gd" id="2"]

[node name="Pond" type="Sprite2D"]
texture = ExtResource("1")
script = ExtResource("2")
''',
    'water.gd': 'extends Sprite2D\n# preload("res://comment.png")\nconst ICON = preload("res://art/花.png")\n',
    'art/花.png': sample_png(),
    'art/Leaf.png': sample_png(),
}
def output(folder,name,files,mode=ZIP_DEFLATED):
    with ZipFile(folder/(name+'.zip'),'w',mode) as z:
        for path,data in files.items():
            z.writestr(path,data)
        z.comment=b'packcheck fixture'
def generate(folder):
    folder.mkdir(exist_ok=True,parents=True)
    output(folder,'clean',base)
    broken=dict(base)
    del broken['art/花.png']
    broken['art/leaf.png']=broken.pop('art/Leaf.png')
    output(folder,'broken',broken)
    many={p+'/'+k:v for p in ('demo','demo/plugins/project') for k,v in base.items()}
    del many['demo/plugins/project/art/花.png']
    output(folder,'nested',many,ZIP_STORED)
    output(folder,'outside',dict(base,**{'escape.gd':'extends Node\nvar n=load("res://../x")'}))
    output(folder,'risk',dict(base,**{'.git/config':'','.godot/cache':'','game.pck':'','.env':'','export_credentials.cfg':''}))
    output(folder,'paths',dict(base,**{
        'subdir/test.gd':'''extends "../water.gd"
var desc = "res://ignore.png"
var doc = """
load("res://ignored.png")
"""
var tex = preload(
   'res://art/Leaf.png'
)
var alt = load("res://art/" + desc)
var lamp = load("uid://abcdef")
''',
        'subdir/test.gdshader':'/* #include "skip" */\n#include "../lib.gdshaderinc"\n',
        'lib.gdshaderinc':'',
        'bad.tres':'[ext_resource type="Texture2D" uid="uid://abc" path="res://old.png" id="1"]',
    }))
    output(folder,'collision',dict(base,**{'art/LEAF.PNG':b''}))
    output(folder,'unsafe',{'../project.godot':''})
    output(folder,'noproj',{'docs/notes.txt':'not a project'})
    output(folder,'oversize',dict(base,**{'large.gd':'#'*(4*1024*1024+1)}))
    output(folder,'checksum',base,ZIP_STORED)
    crc=folder/'checksum.zip'
    crc.write_bytes(crc.read_bytes().replace(b'config_version',b'config_versioN',1))

if __name__=='__main__':
    generate(Path(sys.argv[1]))
