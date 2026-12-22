"""Adaptadores isolados implementando a interface unica ``SourceAdapter``."""
from .kabum_source import KabumSourceAdapter
from .pichau_source import PichauSourceAdapter
from .terabyte_source import TerabyteSourceAdapter

__all__ = ["KabumSourceAdapter", "PichauSourceAdapter", "TerabyteSourceAdapter"]
