/**
 * The logo the SAMPLE laboratory prints — the mark every preview draws where
 * there is no real laboratory behind it, which is every preview in the portal.
 *
 * Inlined as a data URL, and small enough (about 4 KB) to be. A preview has to
 * draw with no network and nothing uploaded; the same picture has to survive
 * into a print job and a PDF export, which render the sheet outside the page it
 * was previewed in; and an `<img src>` pointing at one app’s asset folder would
 * break in the other app that draws the same sheet.
 *
 * Split into lines so a diff can show a change rather than one 5,600-character
 * line. To replace it, re-encode the PNG and paste the new lines — nothing else
 * reads this constant.
 */
export const SAMPLE_LAB_LOGO = `data:image/png;base64,${[
  'iVBORw0KGgoAAAANSUhEUgAAAUAAAADYCAMAAACtDMoCAAAAAXNSR0IB2cksfwAAAAlwSFlzAAAWJQAAFiUBSVIk8AAAAppQ',
  'TFRFAAAAABoiAMb/ABoiABoiABoiAMb/AMb/ABoiABoiABoiABoiABoiABoiABoiABoiABoiABoiABoiABoiABoiABoiABoi',
  'ABoiABoiABoiABoiABoiABoiABoiABoiAMb/AMb/ABoiABoiAMb/AMb/AMb/ABoiAMb/AMb/ABoiABoiABoiABoiAMb/ABoi',
  'ABoiAMb/AMb/AMb/ABoiABoiAMb/AMb/ABoiABoiAMb/ABoiAMb/AMb/AMb/AMb/AMb/AMb/AMb/ABoiAMb/AMb/ABoiABoi',
  'AMb/AMb/ABoiAMb/ABoiAMb/AMb/AMb/AMb/AMb/AMb/ABoiABoiABoiABoiABoiABoiAMb/ABoiABoiAMb/AMb/AMb/AMb/',
  'ABoiAMb/ABoiAMb/AMb/AMb/AMb/AMb/AMb/ABoiABoiABoiABoiABoiABoiAMb/AMb/ABoiAMb/ABoiAMb/ABoiAMb/AMb/',
  'ABoiAMb/ABoiABoiABoiAMb/AMb/ABoiAMb/ABoiAMb/AMb/AMb/ABoiAMb/AMb/ABoiABoiAMb/AMb/AMb/AMb/ABoiAMb/',
  'AMb/ABoiABoiAMb/AMb/ABoiAMb/ABoiAMb/AMb/AMb/ABoiAMb/ABoiAMb/AMb/AMb/AMb/ABoiAMb/ABoiABoiABoiAMb/',
  'ABoiAMb/AMb/ABoiAMb/ABoiAMb/AMb/ABoiAMb/AMb/ABoiABoiABoiAMb/ABoiAMb/ABoiAMb/AMb/ABoiAMb/ABoiAMb/',
  'AMb/ABoiAMb/AMb/AMb/ABoiAMb/ABoiABoiABoiAMb/AMb/ABoiAMb/ABoiABoiABoiAMb/ABoiABoiABoiAMb/ABoiABoi',
  'AMb/ABoiAMb/ABoiABoiAMb/AMb/yBVpQAAAAN50Uk5TAP//GPkIwIAQ7Abz5/0M/u/7cSQqlfZskR6Uc2/3pz8VFHj+AY2S',
  '+PsTqjwWB4+E83h/pHtwggEwF5slaA3mthOYi5DwgZ4KvX4eCjCooLni+uvmwIgc6d/GraVgTG2hsbrIIBtACUqFLOLuVrOF',
  'R7U1aJ2/K4iYT9HKgAMOws9a9ew8KN2yGY3vqk7Yiu10QeTWk0rEI9LqWk4onWlCi1Bidq6aNm+HxQWiEFOrVSWDesxXsNra',
  'Y3VclgSua9WiUGstZSAp3Nfh6MvURl833zk0ZEQjZkZ9zr9MOThTRHSHwgAADH1JREFUeJztnfd/FVUaxs8ZDBeSZRGEwKIh',
  'VyAECC1RQksISAlLKAkghqWY0FsISBEQkCYdsVFXqtJcpQpIsYBUwe7qqrv/y05yEzIzmTnlfc9M7vA53x/4iJn7XN4nz5xz',
  '5syZM4RoNBqNRqPRaDQajUaj0Wg0Go1Go9FoNBqNRqPRaDQaDA1u9cqYPc4v9c5njv254Vm/1Oua7555eTmt4qXVfT5XamPC',
  '/sFlc6rVLy3Y8Z5K8Xig49N3qJPzbRooUp/dPMkpnvzpPEXi8cBTH9VyL1ZlSxUxnLfCXf3O5wrE44FmnRq5V2jS5EQCTrzn',
  'mgee4vTefjUV1Ck9ZzX2rtBkzq8Y9U3jmeK01LcOKyjqjWVXaNL6r2D19+Zy1V9RWEwdkNGQWyGl388GqncTEKcfKS0oYPaL',
  'VGh2JrAec4iY+oNbiqsKjm+9ew87jT6WF08sExSnczapLy0QvhWt0ER+5FsqLn63ow/V+c+PEv7R5O8k1TfLqJ8v8KVCf+k8',
  'WqZEOkbusuSClDh936ci/YQzQqtFmYx4M0lxCmhk65gjsiVKjdhWy4onha0jKZA7gStrFD+Jv5IWp619LNYPZsmXSF8TFU+8',
  'Jy/e6Iyf5SqnHsA/Olf0mq4FRP1lXwtWjdQg4xHPC6r/BaS+29eK1dIxBVTiHDF1UAAp7eZvzUrpCiuRZoiIJ8ICKPrriQeA',
  'AaT0VRF1YAAFfz1xATSAdK6I+hioenu/61YFOICUbuCrgwNIV/hfuhrAAaR0DVcc2gKaNEn0v3YVIAJIu3LV4QGk9McAqlcA',
  'IoB0MVcd3AKa/BRA9XgwAaR3eeqYAAoP1OsWTADpaI44ogWkIg1EHIAKIG3ck62OCiB9LhgLcKACSClnSgvTAlK6IBgLUNR7',
  'AmcgO4G4ANJOAZmAoSWuxBSmOK4FpPTDgExAAJoHtDCGqY4MIH0xIBcQIANIV7PEsQGk/w7KBjDYFpA9HYMNYAimY7ABpKw1',
  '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',
  'Gnf+DwMQHxtC9buiAAAAAElFTkSuQmCC',
].join('')}`;
