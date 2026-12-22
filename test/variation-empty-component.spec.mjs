import assert from 'assert';
import { Glyph, Path } from '../src/opentype.mjs';
import { VariationProcessor } from '../src/variationprocessor.mjs';

describe('composites with an empty component', function() {
 const box = [[0,0],[100,0],[100,100]].map(([x,y],i)=>({x,y,onCurve:true,lastPointOfContour:i===2}));
 const place = (glyphIndex,dx)=>({glyphIndex,xScale:1,scale01:0,scale10:0,yScale:1,dx,dy:0});
 const glyphs = [
  new Glyph({name:'empty', index:0, path:new Path()}),
  new Glyph({name:'box', index:1, path:new Path(), points:box}),
  Object.assign(new Glyph({name:'both', index:2, path:new Path(), points:box.map((point)=>({...point}))}), {isComposite:true, components:[place(0,50),place(1,20)]}),
 ];
 it('keeps the other components in place', function() {
  const processor = new VariationProcessor({unitsPerEm:1000, tables:{}, glyphs:{get:(index)=>glyphs[index]}});
  const points = glyphs[2].points.map((point)=>({...point}));
  processor.transformComponentsSimple(glyphs[2], points, {});
  assert.deepEqual(points.map(({x,y})=>[x,y]), [[20,0],[120,0],[120,100]]);
 });
});
