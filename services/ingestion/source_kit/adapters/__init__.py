"""Adaptadores isolados implementando a interface unica ``SourceAdapter``."""
from .kabum_source import KabumSourceAdapter
from .lomadee_source import LomadeeSourceAdapter
from .pichau_source import PichauSourceAdapter
from .terabyte_source import TerabyteSourceAdapter

__all__ = ["KabumSourceAdapter", "LomadeeSourceAdapter", "PichauSourceAdapter", "TerabyteSourceAdapter"]
