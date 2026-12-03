Sensor handbook
===============

Open :menuselection:`File --> Open` and press :kbd:`Ctrl+O`.
Select :guilabel:`Preview` to inspect :file:`sensor.rst`.

.. _bench-label:

Bench calibration
-----------------

See :ref:`bench-label` or :ref:`the bench procedure <bench-label>`.
The :py:class:`~sensors.hardware.Probe` is described in
:doc:`Hardware reference <hardware>`.

.. note::

   Keep the probe level while the status light is on.

.. code-block:: python

   probe.calibrate()

.. toctree::
   :caption: Related pages
   :maxdepth: 1

   Hardware reference <hardware>
   service/*
   Project website <https://example.org/>

.. py:function:: calibrate(probe)

   Returns the calibration reading.
